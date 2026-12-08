import Cocoa
import FlutterMacOS

class MainFlutterWindow: NSWindow {
  private var windowChannel: FlutterMethodChannel?

  override func awakeFromNib() {
    let flutterViewController = FlutterViewController()
    let initialSize = NSSize(width: 1360, height: 860)
    self.contentViewController = flutterViewController
    self.setContentSize(initialSize)
    self.minSize = NSSize(width: 900, height: 600)
    self.title = "Yggdrasill"

    // 一体式无黑条透明标题栏：保留原生交通灯与全屏行为，由 Flutter 顶栏空白区接管拖拽与双击缩放。
    self.styleMask.insert(.fullSizeContentView)
    self.titlebarAppearsTransparent = true
    self.titleVisibility = .hidden
    self.isMovableByWindowBackground = false
    self.collectionBehavior.insert(.fullScreenPrimary)
    self.setFrameAutosaveName("YggdrasillMainWindow")
    self.center()

    RegisterGeneratedPlugins(registry: flutterViewController)

    let channel = FlutterMethodChannel(
      name: "yggdrasill/window",
      binaryMessenger: flutterViewController.engine.binaryMessenger
    )
    channel.setMethodCallHandler { [weak self] call, result in
      guard let window = self else {
        result(nil)
        return
      }
      switch call.method {
      case "startDragging":
        if let event = NSApp.currentEvent {
          window.performDrag(with: event)
        }
        result(nil)
      case "toggleMaximize":
        window.performZoom(nil)
        result(nil)
      default:
        result(FlutterMethodNotImplemented)
      }
    }
    self.windowChannel = channel

    super.awakeFromNib()
  }
}
