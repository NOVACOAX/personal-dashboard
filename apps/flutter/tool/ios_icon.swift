// Draws Hearth's icon (the Android adaptive icon `ic_launcher_foreground.xml` on #1E2152) as a 1024 px PNG for iOS.
// Run: swift tool/ios_icon.swift out.png
import AppKit
import CoreGraphics

let size = 1024.0
let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon.png"
let space = CGColorSpaceCreateDeviceRGB()
let ctx = CGContext(data: nil, width: Int(size), height: Int(size), bitsPerComponent: 8, bytesPerRow: 0, space: space,
                    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
// Android's 108 dp canvas, of which the middle 72 dp show on iOS: y down like the vector drawable.
ctx.translateBy(x: 0, y: size)
ctx.scaleBy(x: size / 72, y: -size / 72)
ctx.translateBy(x: -18, y: -18)

func rgb(_ hex: Int, _ a: CGFloat = 1) -> CGColor {
  CGColor(red: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: a)
}
ctx.setFillColor(rgb(0x1E2152))
ctx.fill(CGRect(x: 18, y: 18, width: 72, height: 72))

let c = CGPoint(x: 54, y: 54)
let top = -CGFloat.pi / 2
/// One ring: the faint track, then the arc from the top clockwise through `sweep` degrees.
func ring(_ r: CGFloat, _ color: Int, sweep: CGFloat) {
  ctx.setLineWidth(6)
  ctx.setLineCap(.round)
  ctx.setStrokeColor(rgb(color, 0.22))
  ctx.addArc(center: c, radius: r, startAngle: 0, endAngle: 2 * .pi, clockwise: false)
  ctx.strokePath()
  ctx.setStrokeColor(rgb(color))
  // In this y-down space, increasing angles run clockwise on screen.
  ctx.addArc(center: c, radius: r, startAngle: top, endAngle: top + sweep * .pi / 180, clockwise: false)
  ctx.strokePath()
}
ring(28, 0x55B6FF, sweep: 300) // water
ring(20, 0x4DD0C1, sweep: 230) // steps
ring(12, 0xEAB53E, sweep: 160) // reading
ctx.setFillColor(rgb(0xFFFFFF))
ctx.fillEllipse(in: CGRect(x: 50, y: 50, width: 8, height: 8))

let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
