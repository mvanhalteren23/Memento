package io.github.mvanhalteren23.memento

import org.json.JSONArray
import org.json.JSONObject

/** Place reminders: the saved places with open reminders, as the server sends them. Pure (unit-tested). */
object Places {
    data class Item(val id: String, val title: String, val onLeave: Boolean)
    data class Place(val id: String, val name: String, val lat: Double, val lng: Double, val radiusM: Float, val items: List<Item>)

    const val MIN_RADIUS_M = 100f

    /** GPS wobble at the edge of a place shouldn't buzz twice. */
    const val COOLDOWN_MS = 30 * 60_000L

    /** From GET /api/android/places, or the copy kept on the phone. Null if it isn't that answer. */
    fun parse(body: String): List<Place>? {
        val arr = runCatching { JSONObject(body).optJSONArray("places") }.getOrNull() ?: return null
        return (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val id = o.optString("id").ifBlank { return@mapNotNull null }
            val lat = o.optDouble("lat", Double.NaN)
            val lng = o.optDouble("lng", Double.NaN)
            if (lat.isNaN() || lng.isNaN() || lat !in -90.0..90.0 || lng !in -180.0..180.0) return@mapNotNull null
            val its = o.optJSONArray("items") ?: JSONArray()
            val items = (0 until its.length()).mapNotNull { j ->
                val x = its.optJSONObject(j) ?: return@mapNotNull null
                val iid = x.optString("id").ifBlank { return@mapNotNull null }
                Item(iid, x.optString("title"), x.optString("trigger") == "leave")
            }
            if (items.isEmpty()) null else Place(id, o.optString("name"), lat, lng, maxOf(MIN_RADIUS_M, o.optDouble("radiusM", 150.0).toFloat()), items)
        }.take(100)
    }

    fun encode(places: List<Place>): String {
        val arr = JSONArray()
        places.forEach { p ->
            val items = JSONArray()
            p.items.forEach { items.put(JSONObject().put("id", it.id).put("title", it.title).put("trigger", if (it.onLeave) "leave" else "arrive")) }
            arr.put(JSONObject().put("id", p.id).put("name", p.name).put("lat", p.lat).put("lng", p.lng).put("radiusM", p.radiusM.toDouble()).put("items", items))
        }
        return JSONObject().put("places", arr).toString()
    }

    fun itemsFor(p: Place, leaving: Boolean): List<Item> = p.items.filter { it.onLeave == leaving }

    /** After Done on the phone: that reminder must not buzz again before the next sync. */
    fun without(places: List<Place>, itemId: String): List<Place> =
        places.map { p -> p.copy(items = p.items.filter { it.id != itemId }) }.filter { it.items.isNotEmpty() }

    /** What has to be watched (not the titles), so an unchanged list isn't registered again. */
    fun fenceKey(places: List<Place>): String =
        places.sortedBy { it.id }.joinToString("|") { p -> "${p.id},${p.lat},${p.lng},${p.radiusM},${p.items.any { !it.onLeave }},${p.items.any { it.onLeave }}" }

    fun title(p: Place, leaving: Boolean): String = if (leaving) "Leaving ${p.name}" else "At ${p.name}"
}
