import Cocoa
import FlutterMacOS

class MainFlutterWindow: NSWindow {
  override func awakeFromNib() {
    let flutterViewController = FlutterViewController()
    let initialSize = NSSize(width: 1360, height: 860)
    self.contentViewController = flutterViewController
    self.setContentSize(initialSize)
    self.minSize = NSSize(width: 960, height: 640)
    self.title = "Yggdrasill"
    self.center()

    RegisterGeneratedPlugins(registry: flutterViewController)

    super.awakeFromNib()
  }
}
