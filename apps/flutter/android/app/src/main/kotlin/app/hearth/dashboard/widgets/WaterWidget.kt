package app.hearth.dashboard.widgets

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.SharedPreferences
import android.view.View
import android.widget.RemoteViews
import es.antonborri.home_widget.HomeWidgetProvider
import app.hearth.dashboard.R

/** Glasses of water today, with +1. The count includes taps still waiting to send (the cloud icon). */
class WaterWidget : HomeWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray, widgetData: SharedPreferences) {
        for (id in appWidgetIds) {
            val views = RemoteViews(context.packageName, R.layout.widget_water).apply {
                setTextViewText(R.id.water_count, widgetData.int("water.glasses").toString())
                setTextViewText(R.id.water_count_of, "of ${widgetData.int("water.goalGlasses", 8)}")
                setViewVisibility(R.id.widget_water_pending, if (widgetData.getBoolean("water.pending", false)) View.VISIBLE else View.GONE)
                setOnClickPendingIntent(R.id.water_add, background(context, "homewidget://water/add"))
                setOnClickPendingIntent(android.R.id.background, openApp(context, "homewidget://open/today"))
            }
            appWidgetManager.updateAppWidget(id, views)
        }
    }
}
