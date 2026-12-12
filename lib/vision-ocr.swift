import CoreGraphics
import Foundation
import Vision

private struct Fragment {
    let box: CGRect
    let text: String
    let confidence: Double
}

private struct PageResult: Encodable {
    let page: Int
    let text: String
    let confidence: Double
}

// Both Core Graphics and Vision use a bottom-left origin. Applying the PDF's
// drawing transform once handles crop-box offsets and /Rotate without mirroring.
private func rasterize(_ page: CGPDFPage) -> CGImage? {
    let box = page.getBoxRect(.cropBox)
    guard box.width.isFinite, box.height.isFinite, box.width > 0, box.height > 0 else { return nil }
    let rotated = page.rotationAngle % 180 != 0
    let scale = 3000 / max(box.width, box.height)
    let w = (rotated ? box.height : box.width) * scale
    let h = (rotated ? box.width : box.height) * scale
    guard w >= 1, h >= 1, w < 3001, h < 3001 else { return nil }
    let width = Int(ceil(w)), height = Int(ceil(h))
    guard let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                              bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
    let bounds = CGRect(x: 0, y: 0, width: width, height: height)
    ctx.setFillColor(CGColor(gray: 1, alpha: 1))
    ctx.fill(bounds)
    ctx.concatenate(page.getDrawingTransform(.cropBox, rect: bounds, rotate: 0, preserveAspectRatio: true))
    ctx.drawPDFPage(page)
    return ctx.makeImage()
}

private func joinRow(_ fragments: [Fragment], aspect: CGFloat) -> String {
    var result = ""
    var previous: CGRect?
    for fragment in fragments.sorted(by: { $0.box.minX < $1.box.minX }) {
        if let last = previous {
            let gap = (fragment.box.minX - last.maxX) * aspect
            let height = min(fragment.box.height, last.height)
            if gap > height * 1.25 {
                result += "  " // Preserve a gap before a date or another column.
            } else if gap > height * 0.32 ||
                      (result.last?.isASCII == true && fragment.text.first?.isASCII == true) {
                result += " "
            }
        }
        result += fragment.text
        previous = fragment.box
    }
    return result
}

private func recognize(_ page: CGPDFPage, number: Int) throws -> PageResult? {
    guard let image = rasterize(page) else { return nil }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["zh-Hans", "en-US"]
    request.usesLanguageCorrection = true
    try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
    let fragments = (request.results ?? []).compactMap { item -> Fragment? in
        guard let candidate = item.topCandidates(1).first else { return nil }
        let text = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        return Fragment(box: item.boundingBox, text: text, confidence: Double(candidate.confidence))
    }.sorted { $0.box.midY > $1.box.midY }
    guard !fragments.isEmpty else { return nil }

    var rows: [[Fragment]] = []
    var score = 0.0, weight = 0.0
    for fragment in fragments {
        let box = fragment.box
        let count = Double(fragment.text.count)
        score += fragment.confidence * count
        weight += count
        if let last = rows.last?.first?.box,
           abs(last.midY - box.midY) <= min(last.height, box.height) * 0.45 {
            rows[rows.count - 1].append(fragment)
        } else {
            rows.append([fragment])
        }
    }
    let aspect = CGFloat(image.width) / CGFloat(image.height)
    let text = rows.map { joinRow($0, aspect: aspect) }.joined(separator: "\n")
    return PageResult(page: number, text: text, confidence: score / weight)
}

private func run() -> [PageResult] {
    let data = FileHandle.standardInput.readDataToEndOfFile()
    guard let provider = CGDataProvider(data: data as CFData),
          let pdf = CGPDFDocument(provider), pdf.isUnlocked else { return [] }
    var result: [PageResult] = []
    for arg in CommandLine.arguments.dropFirst() {
        guard let number = Int(arg), number > 0, number <= pdf.numberOfPages else { continue }
        autoreleasepool {
            if let page = pdf.page(at: number), let match = try? recognize(page, number: number) {
                result.append(match)
            }
        }
    }
    return result
}

if let output = try? JSONEncoder().encode(run()) {
    FileHandle.standardOutput.write(output)
}
