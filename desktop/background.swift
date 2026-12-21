import AppKit

for scale in [1, 2] {
  let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: 600 * scale, pixelsHigh: 340 * scale,
    bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
    colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
  let context = NSGraphicsContext.current!.cgContext
  context.scaleBy(x: CGFloat(scale), y: CGFloat(scale))
  let bounds = NSRect(x: 0, y: 0, width: 600, height: 340)
  NSGradient(starting: NSColor(red: 0.925, green: 0.949, blue: 1, alpha: 1), ending: .white)!.draw(
    in: bounds, angle: 90)
  let blue = NSColor(red: 0.21, green: 0.38, blue: 0.90, alpha: 1)
  let style = NSMutableParagraphStyle()
  style.alignment = .center
  ("RealIDE" as NSString).draw(
    in: NSRect(x: 0, y: 247, width: 600, height: 48),
    withAttributes: [
      .font: NSFont.systemFont(ofSize: 28, weight: .bold),
      .foregroundColor: NSColor(red: 0.1, green: 0.16, blue: 0.29, alpha: 1),
      .paragraphStyle: style,
    ])
  let arrow = NSBezierPath()
  arrow.move(to: NSPoint(x: 271, y: 162))
  arrow.line(to: NSPoint(x: 329, y: 162))
  arrow.move(to: NSPoint(x: 314, y: 177))
  arrow.line(to: NSPoint(x: 329, y: 162))
  arrow.line(to: NSPoint(x: 314, y: 147))
  blue.setStroke()
  arrow.lineWidth = 4
  arrow.lineCapStyle = .round
  arrow.lineJoinStyle = .round
  arrow.stroke()
  let name = CommandLine.arguments[1] + (scale == 1 ? ".png" : "@2x.png")
  try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: name))
}
