import SwiftUI
import WidgetKit

/// Hearth's desktop widgets: the iPhone's three (shared code) and the Mac's own five (`widgets_shared/`).
@main
struct HearthMacWidgetsBundle: WidgetBundle {
  var body: some Widget {
    WaterWidget()
    PlantsWidget()
    TimerWidget()
    TodayWidget()
    StreaksWidget()
    ScreenWidget()
    StepsWidget()
    StripWidget()
  }
}
