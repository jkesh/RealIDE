import AppKit

let dir = URL(fileURLWithPath: CommandLine.arguments[1])
for size in [16, 32, 128, 256, 512] {
  for scale in [1, 2] {
    let side = size * scale
    let bitmap = NSBitmapImageRep(
      bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side, bitsPerSample: 8,
      samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
      bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
    let c = NSGraphicsContext.current!.cgContext
    c.scaleBy(x: CGFloat(side) / 1024, y: CGFloat(side) / 1024)
    let shape = NSBezierPath(
      roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 186, yRadius: 186)
    NSGradient(
      starting: NSColor(red: 0.32, green: 0.55, blue: 1, alpha: 1),
      ending: NSColor(red: 0.13, green: 0.23, blue: 0.82, alpha: 1))!.draw(in: shape, angle: -90)
    c.translateBy(x: 96, y: 928)
    c.scaleBy(x: 26, y: -26)
    c.setFillColor(NSColor.white.cgColor)
    c.move(to: CGPoint(x: 8, y: 25))
    c.addLine(to: CGPoint(x: 8, y: 7))
    c.addLine(to: CGPoint(x: 18, y: 7))
    c.addQuadCurve(to: CGPoint(x: 25, y: 13), control: CGPoint(x: 25, y: 7))
    c.addQuadCurve(to: CGPoint(x: 19, y: 19), control: CGPoint(x: 25, y: 19))
    for p in [(25, 25), (19, 25), (12, 17), (12, 25)] { c.addLine(to: CGPoint(x: p.0, y: p.1)) }
    c.closePath()
    c.move(to: CGPoint(x: 12, y: 11))
    c.addLine(to: CGPoint(x: 12, y: 16))
    c.addLine(to: CGPoint(x: 18, y: 16))
    c.addQuadCurve(to: CGPoint(x: 21, y: 13.5), control: CGPoint(x: 21, y: 16))
    c.addQuadCurve(to: CGPoint(x: 18, y: 11), control: CGPoint(x: 21, y: 11))
    c.closePath()
    c.drawPath(using: .eoFill)
    let filename = "icon_\(size)x\(size)" + (scale == 1 ? "" : "@2x") + ".png"
    try! bitmap.representation(using: .png, properties: [:])!.write(
      to: dir.appendingPathComponent(filename))
  }
}
