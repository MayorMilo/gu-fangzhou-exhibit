// Builds the depth layers for the immersive version, entirely on this Mac (no image leaves the machine).
// For each input: <id>.jpg (enhanced still), and if a subject is found <id>-fg.png (cutout) + <id>-bg.jpg (backdrop with the subject filled in).
// Enhancement is non-generative (resampling, noise reduction, sharpening) so faces in the historical photos are never invented.
import Foundation
import Vision
import CoreImage
import CoreImage.CIFilterBuiltins

let args = CommandLine.arguments
guard args.count == 3 else { print("usage: layers.swift <inputDir> <outputDir>"); exit(1) }
let inDir = URL(fileURLWithPath: args[1]), outDir = URL(fileURLWithPath: args[2])
let space = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CIContext(options: [.workingColorSpace: space])

func enhance(_ img: CIImage) -> CIImage {
    let long = max(img.extent.width, img.extent.height)
    let scale = max(1, min(1800 / long, 3))
    let den = CIFilter.noiseReduction()
    den.inputImage = img.clampedToExtent(); den.noiseLevel = 0.015; den.sharpness = 0.4
    let up = CIFilter.lanczosScaleTransform()
    up.inputImage = den.outputImage!; up.scale = Float(scale)
    let sharp = CIFilter.unsharpMask()
    sharp.inputImage = up.outputImage!; sharp.radius = 1.8; sharp.intensity = 0.45
    let size = CGRect(x: 0, y: 0, width: (img.extent.width * scale).rounded(.down), height: (img.extent.height * scale).rounded(.down))
    return sharp.outputImage!.cropped(to: size)
}

func rgba(_ img: CIImage, _ w: Int, _ h: Int) -> [UInt8] {
    var buf = [UInt8](repeating: 0, count: w * h * 4)
    ctx.render(img, toBitmap: &buf, rowBytes: w * 4, bounds: CGRect(x: 0, y: 0, width: w, height: h), format: .RGBA8, colorSpace: space)
    return buf
}
func image(_ buf: [UInt8], _ w: Int, _ h: Int) -> CIImage {
    CIImage(bitmapData: Data(buf), bytesPerRow: w * 4, size: CGSize(width: w, height: h), format: .RGBA8, colorSpace: space)
}
func jpeg(_ img: CIImage, _ url: URL) throws {
    try ctx.writeJPEGRepresentation(of: img, to: url, colorSpace: space,
        options: [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 0.84])
}

// push-pull fill: average the known pixels down a pyramid, then fill the holes back up
func fill(_ c: [Float], _ a: [Float], _ w: Int, _ h: Int) -> [Float] {
    if a.allSatisfy({ $0 >= 0.999 }) || (w == 1 && h == 1) { return c }
    let sw = max(1, w / 2), sh = max(1, h / 2)
    var sc = [Float](repeating: 0, count: sw * sh * 3), sa = [Float](repeating: 0, count: sw * sh)
    for y in 0..<h { for x in 0..<w {
        let i = y * w + x, j = min(y / 2, sh - 1) * sw + min(x / 2, sw - 1)
        sa[j] += a[i]; for k in 0..<3 { sc[j * 3 + k] += c[i * 3 + k] * a[i] }
    } }
    for j in 0..<(sw * sh) { if sa[j] > 0 { for k in 0..<3 { sc[j * 3 + k] /= sa[j] }; sa[j] = min(1, sa[j]) } }
    let low = fill(sc, sa, sw, sh)
    var out = c
    for y in 0..<h { for x in 0..<w {
        let i = y * w + x
        if a[i] >= 0.999 { continue }
        let fx = max(0, min(Float(sw - 1), (Float(x) + 0.5) / 2 - 0.5)), fy = max(0, min(Float(sh - 1), (Float(y) + 0.5) / 2 - 0.5))
        let x0 = Int(fx), y0 = Int(fy), x1 = min(x0 + 1, sw - 1), y1 = min(y0 + 1, sh - 1)
        let tx = fx - Float(x0), ty = fy - Float(y0)
        for k in 0..<3 {
            let top = low[(y0 * sw + x0) * 3 + k] * (1 - tx) + low[(y0 * sw + x1) * 3 + k] * tx
            let bot = low[(y1 * sw + x0) * 3 + k] * (1 - tx) + low[(y1 * sw + x1) * 3 + k] * tx
            out[i * 3 + k] = c[i * 3 + k] * a[i] + (top * (1 - ty) + bot * ty) * (1 - a[i])
        }
    } }
    return out
}

var report: [String: [String: Any]] = [:]
for file in try FileManager.default.contentsOfDirectory(at: inDir, includingPropertiesForKeys: nil).sorted(by: { $0.path < $1.path }) {
    guard let src = CIImage(contentsOf: file) else { continue }
    let id = file.deletingPathExtension().lastPathComponent
    let still = enhance(src)
    let w = Int(still.extent.width), h = Int(still.extent.height)
    try jpeg(still, outDir.appendingPathComponent("\(id).jpg"))
    var info: [String: Any] = ["w": w, "h": h, "fg": false]

    let request = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(ciImage: still)
    let faces = VNDetectFaceRectanglesRequest(), people = VNDetectHumanRectanglesRequest()
    people.upperBodyOnly = true
    try handler.perform([request, faces, people])
    // only people are lifted out: cutting buildings or landscapes leaves an obvious smear behind them
    let hasPeople = !(faces.results ?? []).isEmpty || !(people.results ?? []).isEmpty
    if hasPeople, let result = request.results?.first {
        let pb = try result.generateScaledMaskForImage(forInstances: result.allInstances, from: handler)
        let mask = CIImage(cvPixelBuffer: pb)
        let m = rgba(mask, w, h), p = rgba(still, w, h)
        var minX = w, minY = h, maxX = 0, maxY = 0, area = 0
        for y in 0..<h { for x in 0..<w where m[(y * w + x) * 4] > 127 {
            area += 1; minX = min(minX, x); maxX = max(maxX, x); minY = min(minY, y); maxY = max(maxY, y)
        } }
        let frac = Double(area) / Double(w * h)
        if frac > 0.03 && frac < 0.85 {
            var fg = p
            for i in 0..<(w * h) {
                let a = Int(m[i * 4])
                for k in 0..<3 { fg[i * 4 + k] = UInt8(Int(p[i * 4 + k]) * a / 255) }   // premultiplied
                fg[i * 4 + 3] = UInt8(a)
            }
            try ctx.writePNGRepresentation(of: image(fg, w, h), to: outDir.appendingPathComponent("\(id)-fg.png"), format: .RGBA8, colorSpace: space)
            // grow the hole a little so no outline of the subject survives in the backdrop
            let grow = CIFilter.morphologyMaximum()
            grow.inputImage = mask; grow.radius = Float(max(w, h)) / 90
            let gm = rgba(grow.outputImage!.cropped(to: still.extent), w, h)
            var c = [Float](repeating: 0, count: w * h * 3), a = [Float](repeating: 0, count: w * h)
            for i in 0..<(w * h) {
                a[i] = gm[i * 4] > 20 ? 0 : 1
                for k in 0..<3 { c[i * 3 + k] = Float(p[i * 4 + k]) }
            }
            let filled = fill(c, a, w, h)
            var bg = p
            for i in 0..<(w * h) { for k in 0..<3 { bg[i * 4 + k] = UInt8(max(0, min(255, filled[i * 3 + k]))) } }
            try jpeg(image(bg, w, h), outDir.appendingPathComponent("\(id)-bg.jpg"))
            info["fg"] = true
            info["box"] = [Double(minX) / Double(w), Double(minY) / Double(h), Double(maxX - minX) / Double(w), Double(maxY - minY) / Double(h)]
        }
    }
    report[id] = info
    print(id, w, h, info["fg"] as! Bool ? "cutout" : "flat")
}
try JSONSerialization.data(withJSONObject: report).write(to: outDir.appendingPathComponent("report.json"))
