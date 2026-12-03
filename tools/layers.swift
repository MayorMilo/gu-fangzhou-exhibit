// Builds the depth layers for the immersive version, entirely on this Mac (no image leaves the machine).
// Reads a job file written by make_layers.mjs: [{id, file, art}] (art = one entry of immersive/art.json).
// For each image writes:
//   <id>-plate.jpg  the farthest layer: the photo, widened by extending its own backdrop, with the nearer layers lifted out and filled in
//   <id>-<k>.png    each nearer layer, cropped to its own bounds
// Enhancement is non-generative (resampling, noise reduction, sharpening) so faces in the historical photos are never invented.
import Foundation
import Vision
import CoreImage
import CoreImage.CIFilterBuiltins

let args = CommandLine.arguments
guard args.count == 3 else { print("usage: layers <job.json> <outputDir>"); exit(1) }
let outDir = URL(fileURLWithPath: args[2])
let space = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CIContext(options: [.workingColorSpace: space])

// MARK: pixels
struct Img { var w: Int; var h: Int; var c: [Float] }   // RGB, 0...255
func rgba(_ img: CIImage, _ w: Int, _ h: Int) -> [UInt8] {
    var buf = [UInt8](repeating: 0, count: w * h * 4)
    ctx.render(img, toBitmap: &buf, rowBytes: w * 4, bounds: CGRect(x: 0, y: 0, width: w, height: h), format: .RGBA8, colorSpace: space)
    return buf
}
func toImg(_ ci: CIImage, _ w: Int, _ h: Int) -> Img {
    let b = rgba(ci, w, h); var c = [Float](repeating: 0, count: w * h * 3)
    for i in 0..<(w * h) { for k in 0..<3 { c[i * 3 + k] = Float(b[i * 4 + k]) } }
    return Img(w: w, h: h, c: c)
}
func ciFrom(_ c: [Float], _ a: [Float]?, _ w: Int, _ h: Int) -> CIImage {
    var b = [UInt8](repeating: 255, count: w * h * 4)
    for i in 0..<(w * h) {
        let al = a?[i] ?? 1
        for k in 0..<3 { b[i * 4 + k] = UInt8(max(0, min(255, c[i * 3 + k] * al))) }   // premultiplied
        b[i * 4 + 3] = UInt8(max(0, min(255, al * 255)))
    }
    let ci = CIImage(bitmapData: Data(b), bytesPerRow: w * 4, size: CGSize(width: w, height: h), format: .RGBA8, colorSpace: space)
    return ci
}
func jpeg(_ img: CIImage, _ url: URL, _ q: Double = 0.86) throws {
    try ctx.writeJPEGRepresentation(of: img, to: url, colorSpace: space,
        options: [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): q])
}

// MARK: filters on float buffers
// push-pull fill: average the known pixels down a pyramid, then fill the holes back up
func fill(_ c: [Float], _ a: [Float], _ w: Int, _ h: Int) -> [Float] {
    if (w <= 1 && h <= 1) || !a.contains(where: { $0 < 0.999 }) { return c }
    let sw = max(1, (w + 1) / 2), sh = max(1, (h + 1) / 2)
    var sc = [Float](repeating: 0, count: sw * sh * 3), sa = [Float](repeating: 0, count: sw * sh)
    for y in 0..<h { for x in 0..<w {
        let i = y * w + x, j = (y / 2) * sw + (x / 2)
        let al = a[i]; if al <= 0 { continue }
        sa[j] += al; sc[j * 3] += c[i * 3] * al; sc[j * 3 + 1] += c[i * 3 + 1] * al; sc[j * 3 + 2] += c[i * 3 + 2] * al
    } }
    for j in 0..<(sw * sh) where sa[j] > 0 { for k in 0..<3 { sc[j * 3 + k] /= sa[j] }; sa[j] = min(1, sa[j]) }
    let low = fill(sc, sa, sw, sh)
    var out = c
    for y in 0..<h { for x in 0..<w {
        let i = y * w + x; let al = a[i]
        if al >= 0.999 { continue }
        let fx = max(0, min(Float(sw - 1), (Float(x) + 0.5) / 2 - 0.5)), fy = max(0, min(Float(sh - 1), (Float(y) + 0.5) / 2 - 0.5))
        let x0 = Int(fx), y0 = Int(fy), x1 = min(x0 + 1, sw - 1), y1 = min(y0 + 1, sh - 1)
        let tx = fx - Float(x0), ty = fy - Float(y0)
        for k in 0..<3 {
            let top = low[(y0 * sw + x0) * 3 + k] * (1 - tx) + low[(y0 * sw + x1) * 3 + k] * tx
            let bot = low[(y1 * sw + x0) * 3 + k] * (1 - tx) + low[(y1 * sw + x1) * 3 + k] * tx
            out[i * 3 + k] = c[i * 3 + k] * al + (top * (1 - ty) + bot * ty) * (1 - al)
        }
    } }
    return out
}
// separable box blur, repeated 3x ~ gaussian; n channels
func blur(_ src: [Float], _ w: Int, _ h: Int, _ n: Int, _ r: Int) -> [Float] {
    if r < 1 { return src }
    var a = src, b = src
    for _ in 0..<3 {
        for y in 0..<h { for k in 0..<n {
            var s: Float = 0; let row = y * w
            for x in -r...r { s += a[(row + max(0, min(w - 1, x))) * n + k] }
            for x in 0..<w {
                b[(row + x) * n + k] = s / Float(2 * r + 1)
                s += a[(row + min(w - 1, x + r + 1)) * n + k] - a[(row + max(0, x - r)) * n + k]
            }
        } }
        for x in 0..<w { for k in 0..<n {
            var s: Float = 0
            for y in -r...r { s += b[(max(0, min(h - 1, y)) * w + x) * n + k] }
            for y in 0..<h {
                a[(y * w + x) * n + k] = s / Float(2 * r + 1)
                s += b[(min(h - 1, y + r + 1) * w + x) * n + k] - b[(max(0, y - r) * w + x) * n + k]
            }
        } }
    }
    return a
}
func dilate(_ m: [Float], _ w: Int, _ h: Int, _ r: Int) -> [Float] {
    if r < 1 { return m }
    var t = m, o = m
    for y in 0..<h { for x in 0..<w { var v: Float = 0; for d in -r...r { v = max(v, m[y * w + max(0, min(w - 1, x + d))]) }; t[y * w + x] = v } }
    for y in 0..<h { for x in 0..<w { var v: Float = 0; for d in -r...r { v = max(v, t[max(0, min(h - 1, y + d)) * w + x]) }; o[y * w + x] = v } }
    return o
}
func polyMask(_ polys: [[[Double]]], _ sx: Double, _ sy: Double, _ ox: Double, _ oy: Double, _ w: Int, _ h: Int) -> [Float] {
    var m = [Float](repeating: 0, count: w * h)
    let ss = 3   // supersampled rows for smooth edges
    for poly in polys {
        let pts = poly.map { (($0[0] * sx) - ox, ($0[1] * sy) - oy) }
        for y in 0..<h { for s in 0..<ss {
            let py = Double(y) + (Double(s) + 0.5) / Double(ss)
            var xs: [Double] = []
            for i in 0..<pts.count {
                let (x0, y0) = pts[i], (x1, y1) = pts[(i + 1) % pts.count]
                if (y0 <= py && y1 > py) || (y1 <= py && y0 > py) { xs.append(x0 + (py - y0) / (y1 - y0) * (x1 - x0)) }
            }
            xs.sort()
            var i = 0
            while i + 1 < xs.count {
                let a = max(0.0, xs[i]), b = min(Double(w), xs[i + 1])
                if b > a {
                    let ia = Int(a), ib = min(w - 1, Int(b))
                    for x in ia...ib {
                        let cov = min(Double(x + 1), b) - max(Double(x), a)
                        if cov > 0 { m[y * w + x] = min(1, m[y * w + x] + Float(cov / Double(ss))) }
                    }
                }
                i += 2
            }
        } }
    }
    return m
}

// MARK: enhancement
func enhance(_ img: CIImage, _ target: CGFloat) -> CIImage {
    let long = max(img.extent.width, img.extent.height)
    let scale = max(0.5, min(target / long, 3))
    let den = CIFilter.noiseReduction()
    den.inputImage = img.clampedToExtent(); den.noiseLevel = scale > 1.5 ? 0.02 : 0.012; den.sharpness = 0.4
    let up = CIFilter.lanczosScaleTransform()
    up.inputImage = den.outputImage!; up.scale = Float(scale); up.aspectRatio = 1
    let sharp = CIFilter.unsharpMask()
    sharp.inputImage = up.outputImage!; sharp.radius = Float(1.2 * scale); sharp.intensity = 0.4
    let o = img.extent.origin
    let r = CGRect(x: o.x * scale, y: o.y * scale, width: (img.extent.width * scale).rounded(.down), height: (img.extent.height * scale).rounded(.down))
    return sharp.outputImage!.cropped(to: r).transformed(by: CGAffineTransform(translationX: -r.origin.x, y: -r.origin.y))
}

// MARK: job
let job = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: args[1]))) as! [[String: Any]]
var report: [String: Any] = [:]
func num(_ v: Any?, _ d: Double) -> Double { (v as? NSNumber)?.doubleValue ?? d }
func polys(_ v: Any?) -> [[[Double]]] {
    guard let arr = v as? [Any] else { return [] }
    if let first = arr.first as? [Any], first.first is NSNumber { return [arr.map { ($0 as! [Any]).map { num($0, 0) } }] }   // one polygon
    return arr.map { ($0 as! [Any]).map { ($0 as! [Any]).map { num($0, 0) } } }
}

for item in job {
    let id = item["id"] as! String
    let art = item["art"] as? [String: Any] ?? [:]
    guard var src = CIImage(contentsOf: URL(fileURLWithPath: item["file"] as! String)) else { continue }
    src = src.transformed(by: CGAffineTransform(translationX: -src.extent.origin.x, y: -src.extent.origin.y))
    let ow = Double(src.extent.width), oh = Double(src.extent.height)
    let px = (art["px"] as? [Any])?.map { num($0, 0) } ?? [ow, oh]
    // trim scan borders
    let cr = (art["crop"] as? [Any])?.map { num($0, 0) } ?? [0, 0, 0, 0]
    let cx = (cr[0] * ow).rounded(), cy = (cr[1] * oh).rounded()
    let cw = (ow * (1 - cr[0] - cr[2])).rounded(), chh = (oh * (1 - cr[1] - cr[3])).rounded()
    // CI's origin is bottom-left
    let cropped = src.cropped(to: CGRect(x: cx, y: oh - cy - chh, width: cw, height: chh))
        .transformed(by: CGAffineTransform(translationX: -cx, y: -(oh - cy - chh)))
    let photo = enhance(cropped, 1700)
    let w = Int(photo.extent.width), h = Int(photo.extent.height)
    let k = Double(w) / cw                              // enhanced px per original (cropped) px
    let sx = ow / px[0] * k, sy = oh / px[1] * k        // art.json coords -> enhanced px
    let ox = cx * k, oy = cy * k
    let P = toImg(photo, w, h)   // rows run top-down in these buffers

    // canvas: widen to the aspect asked for, room above if asked for
    let padTop = num(art["padTop"], 0), aspect = num(art["aspect"], 0), anchor = num(art["anchor"], 0.5)
    let H = Int((Double(h) * (1 + padTop)).rounded())
    let W = max(w, Int((aspect * Double(H)).rounded()))
    let px0 = Int((anchor * Double(W - w)).rounded()), py0 = H - h

    // masks, in photo space, far to near
    let layerArt = art["layers"] as? [[String: Any]] ?? []
    var masks: [[Float]] = []
    var subjectMask: [Float]? = nil
    func subject() throws -> [Float] {
        if let m = subjectMask { return m }
        let request = VNGenerateForegroundInstanceMaskRequest()
        let handler = VNImageRequestHandler(ciImage: photo)
        try handler.perform([request])
        var m = [Float](repeating: 0, count: w * h)
        if let r = request.results?.first {
            let pb = try r.generateScaledMaskForImage(forInstances: r.allInstances, from: handler)
            let mi = CIImage(cvPixelBuffer: pb)
            let b = rgba(mi, w, h)
            for i in 0..<(w * h) { m[i] = Float(b[i * 4]) / 255 }
        }
        subjectMask = m; return m
    }
    for la in layerArt {
        var m: [Float]
        let spec = la["mask"]
        var add: [[[Double]]] = polys(la["add"]), sub: [[[Double]]] = polys(la["sub"])
        if let s = spec as? String, s == "subject" { m = try subject() }
        else if let d = spec as? [String: Any] {
            m = polyMask(polys(d["poly"]), sx, sy, ox, oy, w, h)
            add += polys(d["add"]); sub += polys(d["sub"])
        } else { m = [Float](repeating: 0, count: w * h) }
        if !add.isEmpty { let a = polyMask(add, sx, sy, ox, oy, w, h); for i in 0..<m.count { m[i] = max(m[i], a[i]) } }
        if !sub.isEmpty { let s = polyMask(sub, sx, sy, ox, oy, w, h); for i in 0..<m.count { m[i] = min(m[i], 1 - s[i]) } }
        if let sp = spec as? String, sp == "subject" {
            // pull the edge in slightly: the outermost pixels of a cutout carry the old background (halos)
            let r = max(1, Int(Double(w) / 700 * num(la["erode"], 1)))
            let inv = dilate(m.map { 1 - $0 }, w, h, r)
            m = blur(inv.map { 1 - $0 }, w, h, 1, 1)
        }
        let feather = num(la["feather"], 0.0)
        if feather > 0 { m = blur(m, w, h, 1, max(1, Int(feather * Double(max(w, h)) / 2))) }
        // where the photo meets the widened backdrop, layers fade out instead of ending on a straight cut
        let fx = Double(w) * 0.07, fy = Double(h) * 0.05
        for y in 0..<h { for x in 0..<w {
            var f = 1.0
            if px0 > 0 { f = min(f, Double(x) / fx) }
            if px0 + w < W { f = min(f, Double(w - 1 - x) / fx) }
            if py0 > 0 { f = min(f, Double(y) / fy) }
            if f < 1 { let t = max(0, f); m[y * w + x] *= Float(t * t * (3 - 2 * t)) }
        } }
        masks.append(m)
    }

    // plate in photo space: lift every layer out (grown a little) and fill the holes
    let grow = max(2, Int(Double(max(w, h)) * 0.004))   // small: the filled ring around a cutout is visible at rest
    // Subject cutouts have crisp edges, so their hole is grown to leave no outline behind; hand-drawn layers have soft
    // edges, so only their solid part is lifted and the feathered edge still blends into the original photo.
    func isSubject(_ li: Int) -> Bool { (layerArt[li]["mask"] as? String) == "subject" }
    func holeOf(_ li: Int) -> [Float] {
        isSubject(li) ? dilate(masks[li], w, h, grow) : masks[li].map { $0 > 0.5 ? 1 : 0 }
    }
    var hole = [Float](repeating: 0, count: w * h)
    for li in masks.indices { let d = holeOf(li); for i in 0..<hole.count { hole[i] = max(hole[i], d[i]) } }
    // erase: background areas painted over from their surroundings (stray objects at the photo's edge)
    let erase = polys(art["erase"])
    if !erase.isEmpty { let e = polyMask(erase, sx, sy, ox, oy, w, h); for i in 0..<hole.count { hole[i] = max(hole[i], e[i]) } }
    let known = hole.map { $0 > 0.02 ? Float(0) : 1 }
    var plateC = fill(P.c, known, w, h)
    // soften the filled area so it reads as out-of-focus backdrop rather than a smear
    if masks.count > 0 {
        let soft = blur(plateC, w, h, 3, max(2, w / 160))
        for i in 0..<(w * h) where known[i] < 1 { for c in 0..<3 { plateC[i * 3 + c] = soft[i * 3 + c] } }
    }

    // widen: place the plate on the canvas and extend its backdrop outwards
    var C = [Float](repeating: 0, count: W * H * 3), A = [Float](repeating: 0, count: W * H)
    for y in 0..<h { for x in 0..<w {
        let i = (y + py0) * W + (x + px0), j = y * w + x
        A[i] = 1; for c in 0..<3 { C[i * 3 + c] = plateC[j * 3 + c] }
    } }
    let fillColor = (art["fill"] as? [Any])?.map { num($0, 0) }
    if W > w || H > h {
        // mirror the photo across its edges, blur it hard, and blend into a smooth push-pull continuation further out
        var M = [Float](repeating: 0, count: W * H * 3)
        for y in 0..<H { for x in 0..<W {
            var u = x - px0, v = y - py0
            if u < 0 { u = -u - 1 }; if u >= w { u = 2 * w - u - 1 }
            if v < 0 { v = -v - 1 }; if v >= h { v = 2 * h - v - 1 }
            u = max(0, min(w - 1, u)); v = max(0, min(h - 1, v))
            for c in 0..<3 { M[(y * W + x) * 3 + c] = plateC[(v * w + u) * 3 + c] }
        } }
        let mb = blur(M, W, H, 3, max(4, h / 28))
        let pp = blur(fill(C, A, W, H), W, H, 3, max(4, h / 20))
        let bandX = Double(w) * 0.09, bandY = Double(h) * 0.07
        for y in 0..<H { for x in 0..<W {
            let i = y * W + x
            let ddx = Double(max(px0 - x, x - (px0 + w - 1), 0)), ddy = Double(max(py0 - y, y - (py0 + h - 1), 0))
            let dist = (ddx * ddx + ddy * ddy).squareRoot()
            let inside = dist == 0
            // distance inside the photo from its nearest widened edge, for a soft seam
            var seam = 1.0
            if inside {
                var e = 1.0
                if px0 > 0 { e = min(e, Double(x - px0) / bandX) }
                if px0 + w < W { e = min(e, Double(px0 + w - 1 - x) / bandX) }
                if py0 > 0 { e = min(e, Double(y - py0) / bandY) }
                seam = max(0, e)
                if seam >= 1 { continue }
            }
            let far = min(1, dist / (Double(h) * 0.6))
            for c in 0..<3 {
                var ext = Float(1 - far) * mb[i * 3 + c] + Float(far) * pp[i * 3 + c]
                if let fc = fillColor { ext = Float(fc[c]) }   // a studio backdrop: extend with its flat colour
                let t = Float(seam * seam * (3 - 2 * seam))
                C[i * 3 + c] = inside ? C[i * 3 + c] * t + ext * (1 - t) : ext
            }
        } }
        let grainAmp = Float(num(art["grain"], 9))
        // film grain over the extension so it matches the photograph's texture
        var seed: UInt64 = 0x9E3779B97F4A7C15
        for y in 0..<H { for x in 0..<W {
            let inside = x >= px0 && x < px0 + w && y >= py0 && y < py0 + h
            seed = seed &* 6364136223846793005 &+ 1442695040888963407
            if inside { continue }
            let g = (Float(seed >> 40 & 0xFFFF) / 65535 - 0.5) * grainAmp
            let i = y * W + x; for c in 0..<3 { C[i * 3 + c] += g }
        } }
    }
    // shadow cast by each layer that asks for one, baked into the plate (after widening, so the extension never mirrors it)
    for (li, la) in layerArt.enumerated() where (la["shadow"] as? Bool) == true {
        let r = max(3, Int(Double(max(w, h)) * 0.02))
        let s = blur(masks[li], w, h, 1, r)
        let dx = Int(Double(w) * 0.012), dy = Int(Double(h) * 0.012)
        for y in 0..<h { for x in 0..<w {
            let sx0 = x - dx, sy0 = y - dy
            if sx0 < 0 || sy0 < 0 { continue }
            let v = s[sy0 * w + sx0] * 0.3
            let i = (y + py0) * W + (x + px0)
            for c in 0..<3 { C[i * 3 + c] *= (1 - v) }
        } }
    }

    try jpeg(ciFrom(C, nil, W, H), outDir.appendingPathComponent("\(id)-plate.jpg"))

    // nearer layers: photo colours, nearer-still layers' regions filled from the layer's own pixels; edges decontaminated
    var layersOut: [[String: Any]] = []
    for (li, la) in layerArt.enumerated() {
        let m = masks[li]
        var occl = [Float](repeating: 0, count: w * h)
        for j in (li + 1)..<max(li + 1, masks.count) where j < masks.count {
            let d = holeOf(j); for i in 0..<occl.count { occl[i] = max(occl[i], d[i]) }
        }
        let decontaminate = isSubject(li)
        // colour source: solid interior pixels not hidden by a nearer layer
        var known = [Float](repeating: 0, count: w * h)
        for i in 0..<(w * h) { known[i] = (m[i] > 0.92 && occl[i] < 0.02) ? 1 : 0 }
        let interior = fill(P.c, known, w, h)
        var col = P.c
        for i in 0..<(w * h) {
            let a = m[i]; if a <= 0 { continue }
            // half-transparent edge pixels carry backdrop colour: pull them toward the subject's own colour
            let t: Float = occl[i] > 0.02 ? 0 : decontaminate ? min(1, max(0, (a - 0.35) / 0.57)) : 1
            for c in 0..<3 { col[i * 3 + c] = P.c[i * 3 + c] * t + interior[i * 3 + c] * (1 - t) }
        }
        // the layer's own bounds
        var minX = w, minY = h, maxX = -1, maxY = -1
        for y in 0..<h { for x in 0..<w where m[y * w + x] > 0.01 { minX = min(minX, x); maxX = max(maxX, x); minY = min(minY, y); maxY = max(maxY, y) } }
        if maxX < 0 { continue }
        let bw = maxX - minX + 1, bh = maxY - minY + 1
        var bc = [Float](repeating: 0, count: bw * bh * 3), ba = [Float](repeating: 0, count: bw * bh)
        for y in 0..<bh { for x in 0..<bw {
            let i = (y + minY) * w + (x + minX), j = y * bw + x
            ba[j] = m[i]; for c in 0..<3 { bc[j * 3 + c] = col[i * 3 + c] }
        } }
        let out = ciFrom(bc, ba, bw, bh)
        try ctx.writePNGRepresentation(of: out, to: outDir.appendingPathComponent("\(id)-\(li).png"), format: .RGBA8, colorSpace: space)
        // rect in canvas fractions
        let r = [Double(minX + px0) / Double(W), Double(minY + py0) / Double(H), Double(bw) / Double(W), Double(bh) / Double(H)]
        // where the solid part of the layer is (for framing): rows/cols with real coverage
        var sMinX = w, sMinY = h, sMaxX = -1, sMaxY = -1
        for y in stride(from: 0, to: h, by: 2) { for x in stride(from: 0, to: w, by: 2) where m[y * w + x] > 0.5 {
            sMinX = min(sMinX, x); sMaxX = max(sMaxX, x); sMinY = min(sMinY, y); sMaxY = max(sMaxY, y) } }
        let solid = sMaxX < 0 ? r : [Double(sMinX + px0) / Double(W), Double(sMinY + py0) / Double(H), Double(sMaxX - sMinX) / Double(W), Double(sMaxY - sMinY) / Double(H)]
        layersOut.append(["f": "\(id)-\(li).png", "r": r, "d": num(la["depth"], 1), "box": solid, "subject": (la["mask"] as? String) == "subject"])
    }
    var entry: [String: Any] = ["w": W, "h": H, "plate": "\(id)-plate.jpg",
                                "photo": [Double(px0) / Double(W), Double(py0) / Double(H), Double(w) / Double(W), Double(h) / Double(H)],
                                "layers": layersOut]
    if let f = art["focus"] as? [Any] {   // given in photo fractions
        entry["focus"] = [(Double(px0) + num(f[0], 0.5) * Double(w)) / Double(W), (Double(py0) + num(f[1], 0.5) * Double(h)) / Double(H)]
    }
    if let f = art["phoneFocus"] as? [Any] {
        entry["phoneFocus"] = [(Double(px0) + num(f[0], 0.5) * Double(w)) / Double(W), (Double(py0) + num(f[1], 0.5) * Double(h)) / Double(H)]
    }
    if let v = art["screenX"] { entry["screenX"] = num(v, 0.68) }
    report[id] = entry
    print(id, W, H, "layers:", layersOut.count)
}
try JSONSerialization.data(withJSONObject: report).write(to: outDir.appendingPathComponent("report.json"))
