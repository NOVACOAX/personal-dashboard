package app.hearth.dashboard.widgets

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import es.antonborri.home_widget.HomeWidgetBackgroundIntent
import es.antonborri.home_widget.HomeWidgetLaunchIntent
import app.hearth.dashboard.MainActivity

/** The values the app writes (`lib/widgets/widget_data.dart`); numbers may arrive as Int or Long. */
internal fun SharedPreferences.int(key: String, default: Int = 0): Int =
    try { getInt(key, default) } catch (_: ClassCastException) { getLong(key, default.toLong()).toInt() }

internal fun SharedPreferences.millis(key: String): Long = getString(key, null)?.toLongOrNull() ?: 0L

/** A button that runs in the background (`widgetBackgroundCallback` in Dart): the tap waits there if offline. */
internal fun background(context: Context, link: String) = HomeWidgetBackgroundIntent.getBroadcast(context, Uri.parse(link))

/** A button that opens the app at a link it understands (the timer's Stop asks for the page there). */
internal fun openApp(context: Context, link: String) = HomeWidgetLaunchIntent.getActivity(context, MainActivity::class.java, Uri.parse(link))
