package app.hearth.dashboard.widgets

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.SharedPreferences
import android.view.View
import android.widget.RemoteViews
import es.antonborri.home_widget.HomeWidgetProvider
import app.hearth.dashboard.R

/** How many plants need water and which, with Water all. */
class PlantsWidget : HomeWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray, widgetData: SharedPreferences) {
        for (id in appWidgetIds) {
            val any = widgetData.getBoolean("plants.any", false)
            val views = RemoteViews(context.packageName, R.layout.widget_plants).apply {
                setTextViewText(R.id.plants_count, widgetData.int("plants.due").toString())
                setTextViewText(R.id.plants_count_of, "due")
                setTextViewText(R.id.plants_sub, widgetData.getString("plants.next", "No plants yet"))
                setViewVisibility(R.id.plants_water, if (any) View.VISIBLE else View.GONE)
                setOnClickPendingIntent(R.id.plants_water, background(context, "homewidget://plants/waterAll"))
                setOnClickPendingIntent(android.R.id.background, openApp(context, "homewidget://open/plants"))
            }
            appWidgetManager.updateAppWidget(id, views)
        }
    }
}
