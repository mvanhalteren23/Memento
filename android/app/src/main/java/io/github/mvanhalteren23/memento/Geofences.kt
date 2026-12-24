package io.github.mvanhalteren23.memento

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.tasks.Tasks
import java.util.concurrent.TimeUnit

/**
 * Watches the saved places that have reminders, using Android's own geofencing (no location is
 * read, kept or sent by Memento). When one fires, the reminder is shown from the copy on the phone,
 * so it works without a connection.
 */
object Geofences {
    private const val CHANNEL = "places"

    fun allowed(ctx: Context): Boolean = granted(ctx, Manifest.permission.ACCESS_FINE_LOCATION) && granted(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION)

    fun granted(ctx: Context, p: String): Boolean = ContextCompat.checkSelfPermission(ctx, p) == PackageManager.PERMISSION_GRANTED

    fun stored(ctx: Context): List<Places.Place> = Places.parse(Prefs(ctx).places).orEmpty()

    /** Make Android watch exactly the stored places. Blocking: call from a worker. */
    @SuppressLint("MissingPermission") // checked in allowed()
    fun register(ctx: Context, force: Boolean = false): Boolean {
        val prefs = Prefs(ctx)
        val places = if (prefs.placesOn && allowed(ctx)) stored(ctx) else emptyList()
        val key = Places.fenceKey(places)
        if (!force && key == prefs.placesKey) return true
        return try {
            val client = LocationServices.getGeofencingClient(ctx)
            Tasks.await(client.removeGeofences(pending(ctx)), 20, TimeUnit.SECONDS)
            if (places.isNotEmpty()) {
                val req = GeofencingRequest.Builder()
                    .setInitialTrigger(0) // already there when the list syncs: don't buzz
                    .addGeofences(places.map(::fence))
                    .build()
                Tasks.await(client.addGeofences(req, pending(ctx)), 20, TimeUnit.SECONDS)
            }
            prefs.placesKey = key
            prefs.placesError = null
            true
        } catch (e: Exception) {
            prefs.placesKey = null
            prefs.placesError = "Android couldn't watch your places. Check that Location is on."
            false
        }
    }

    private fun fence(p: Places.Place): Geofence {
        var kinds = 0
        if (Places.itemsFor(p, leaving = false).isNotEmpty()) kinds = kinds or Geofence.GEOFENCE_TRANSITION_ENTER
        if (Places.itemsFor(p, leaving = true).isNotEmpty()) kinds = kinds or Geofence.GEOFENCE_TRANSITION_EXIT
        return Geofence.Builder()
            .setRequestId(p.id)
            .setCircularRegion(p.lat, p.lng, p.radiusM)
            .setTransitionTypes(kinds)
            .setExpirationDuration(Geofence.NEVER_EXPIRE)
            .setNotificationResponsiveness(60_000)
            .build()
    }

    // Mutable: Google Play services adds the event to it.
    private fun pending(ctx: Context): PendingIntent =
        PendingIntent.getBroadcast(ctx, 1, Intent(ctx, GeofenceReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)

    /** Show the reminders for one place. Returns the item ids shown (none within the cooldown). */
    fun fire(ctx: Context, placeId: String, leaving: Boolean, now: Long = System.currentTimeMillis()): List<String> {
        val prefs = Prefs(ctx)
        if (!prefs.placesOn) return emptyList()
        val place = stored(ctx).firstOrNull { it.id == placeId } ?: return emptyList()
        val items = Places.itemsFor(place, leaving)
        if (items.isEmpty()) return emptyList()
        val cooldownKey = "$placeId:$leaving"
        if (now - prefs.placeFiredAt(cooldownKey) < Places.COOLDOWN_MS) return emptyList()
        prefs.setPlaceFiredAt(cooldownKey, now)

        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Place reminders", NotificationManager.IMPORTANCE_HIGH).apply { description = "When you arrive at or leave a saved place" })
        val tag = "place-$placeId"
        val open = PendingIntent.getActivity(ctx, 2, Intent(ctx, StartActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val b = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(if (items.size == 1) items[0].title else "${Places.title(place, leaving)}: ${items.size} things")
            .setContentText(if (items.size == 1) Places.title(place, leaving) else items.joinToString(", ") { it.title })
            .setContentIntent(open)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
        if (items.size > 1) b.setStyle(NotificationCompat.InboxStyle().also { s -> items.take(6).forEach { s.addLine(it.title) } })
        if (items.size == 1) b.addAction(0, "Done", action(ctx, PlaceActionReceiver.DONE, tag, items[0].id))
        // It stays open, so the next visit reminds again.
        b.addAction(0, "Next visit", action(ctx, PlaceActionReceiver.LATER, tag, null))
        nm.notify(tag, 1, b.build())
        return items.map { it.id }
    }

    private fun action(ctx: Context, what: String, tag: String, itemId: String?): PendingIntent =
        PendingIntent.getBroadcast(
            ctx,
            "$what$tag$itemId".hashCode(),
            Intent(ctx, PlaceActionReceiver::class.java).setAction(what).putExtra("tag", tag).putExtra("itemId", itemId),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
}

/** Google Play services: "arrived at / left one of the places". */
class GeofenceReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val e = GeofencingEvent.fromIntent(intent) ?: return
        if (e.hasError()) {
            // Usually Location was switched off, which drops every geofence: watch them again.
            Prefs(context).placesKey = null
            Work.registerPlaces(context, delayMin = 15)
            return
        }
        val leaving = e.geofenceTransition == Geofence.GEOFENCE_TRANSITION_EXIT
        if (!leaving && e.geofenceTransition != Geofence.GEOFENCE_TRANSITION_ENTER) return
        for (g in e.triggeringGeofences.orEmpty()) {
            val shown = Geofences.fire(context, g.requestId, leaving)
            if (shown.isNotEmpty()) Sync.queueReport(context, Payloads.placeFired(g.requestId, shown, System.currentTimeMillis()))
        }
        Work.flushReports(context)
    }
}

/** The buttons on a place reminder. */
class PlaceActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        intent.getStringExtra("tag")?.let { context.getSystemService(NotificationManager::class.java).cancel(it, 1) }
        val itemId = intent.getStringExtra("itemId")
        if (intent.action == DONE && itemId != null) {
            Prefs(context).places = Places.encode(Places.without(Geofences.stored(context), itemId))
            Sync.queueReport(context, Payloads.itemDone(itemId))
            Work.flushReports(context)
            Work.registerPlaces(context)
        }
    }

    companion object {
        const val DONE = "io.github.mvanhalteren23.memento.PLACE_DONE"
        const val LATER = "io.github.mvanhalteren23.memento.PLACE_LATER"
    }
}

/** Android forgets geofences on a restart (and when the app updates): put them back. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        if (Prefs(context).placesOn) Work.registerPlaces(context, force = true)
    }
}
