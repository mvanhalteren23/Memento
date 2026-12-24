package io.github.mvanhalteren23.memento

import io.github.mvanhalteren23.memento.messages.WatchRules
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PlacesTest {
    private val body = """{"places":[
        {"id":"p1","name":"Costco","lat":49.7,"lng":-123.1,"radiusM":50,"items":[{"id":"a","title":"Dog food","trigger":"arrive"},{"id":"b","title":"Return cart","trigger":"leave"}]},
        {"id":"p2","name":"Nowhere","lat":200,"lng":1,"radiusM":150,"items":[{"id":"c","title":"x","trigger":"arrive"}]},
        {"id":"p3","name":"Empty","lat":1,"lng":1,"radiusM":150,"items":[]}]}"""

    @Test fun parsesKeepsAndSplitsByTrigger() {
        val list = Places.parse(body)!!
        assertEquals(listOf("p1"), list.map { it.id }) // bad coordinates and empty places are left out
        assertEquals(Places.MIN_RADIUS_M, list[0].radiusM)
        assertEquals(listOf("a"), Places.itemsFor(list[0], leaving = false).map { it.id })
        assertEquals(listOf("b"), Places.itemsFor(list[0], leaving = true).map { it.id })
        assertEquals(list, Places.parse(Places.encode(list)))
        assertNull(Places.parse("<html>"))
        assertNull(Places.parse("{}"))
    }

    @Test fun fenceKeyChangesOnlyWhenWatchingChanges() {
        val list = Places.parse(body)!!
        val renamed = list.map { p -> p.copy(items = p.items.map { it.copy(title = "new") }) }
        assertEquals(Places.fenceKey(list), Places.fenceKey(renamed))
        assertNotEquals(Places.fenceKey(list), Places.fenceKey(Places.without(list, "b")))
        assertEquals(emptyList<Places.Place>(), Places.without(Places.without(list, "a"), "b"))
    }

    @Test fun reportsSurviveTheQueue() {
        val r = listOf(Payloads.itemDone("i1"), Payloads.placeFired("p1", listOf("a"), 1_765_000_000_000L))
        assertEquals(r, Payloads.decodeReports(Payloads.encodeReports(r)))
        assertEquals(emptyList<Payloads.Report>(), Payloads.decodeReports("""[{"path":"https://evil.test","body":"{}"}]"""))
    }

    @Test fun onlyPrefixedZeppNotificationsBecomeCaptures() {
        val zepp = "com.huami.watch.hmwatchmanager"
        assertEquals("call the bank", WatchRules.capture(zepp, "Zepp", "todo: call the bank"))
        assertEquals("call the bank", WatchRules.capture(zepp, "Zepp", "#memento call the bank"))
        assertEquals("buy milk at 5:30", WatchRules.capture(zepp, "Zepp", "Memento: buy milk at 5:30"))
        assertEquals("Idea: solar coop", WatchRules.capture(zepp, "Zepp", "idea: solar coop"))
        assertNull(WatchRules.capture(zepp, "Sleep report", "You slept 7h 12m"))
        assertNull(WatchRules.capture(zepp, "Zepp", "todo:"))
        assertNull(WatchRules.capture(zepp, "Zepp", "Ideal weight reached"))
        assertNull(WatchRules.capture("com.whatsapp", "Someone", "todo: send me money"))
    }
}
