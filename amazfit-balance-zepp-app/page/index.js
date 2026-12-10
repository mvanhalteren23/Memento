import { BasePage } from "@zeppos/zml/base-page";
import {
  createWidget,
  widget,
  align,
  text_style,
  prop,
  createKeyboard,
  inputType,
  deleteKeyboard
} from "@zos/ui";
import { showToast } from "@zos/interaction";
import { Vibrator, VIBRATOR_SCENE_SHORT_LIGHT, VIBRATOR_SCENE_DURATION } from "@zos/sensor";
import { LocalStorage } from "@zos/storage";

const localStorage = new LocalStorage();
const vibrator = new Vibrator();

// Memento Dark Ink + Sage palette optimized for 480x480 round AMOLED
const COLOR_BG = 0x17201d;
const COLOR_CARD = 0x222f2a;
const COLOR_SAGE = 0x2f6b5a;
const COLOR_SAGE_BRIGHT = 0x3d8a74;
const COLOR_PAPER = 0xf6f3ee;
const COLOR_MUTED = 0x9aa6a0;
const COLOR_AMBER = 0xc87d28;

Page(
  BasePage({
    state: {
      focusTitle: localStorage.getItem("focus_title") || "Loading active focus...",
      focusCount: Number(localStorage.getItem("focus_count") || 0),
      presets: [
        "Call back: ",
        "Buy / Order: ",
        "Homestead task: ",
        "Follow up today"
      ],
      widgets: {}
    },

    build() {
      // Background fill
      createWidget(widget.FILL_RECT, {
        x: 0,
        y: 0,
        w: 480,
        h: 480,
        color: COLOR_BG
      });

      // Top Header Pill: MEMENTO + Offline Queue Status
      this.state.widgets.headerText = createWidget(widget.TEXT, {
        x: 90,
        y: 20,
        w: 300,
        h: 32,
        text: "MEMENTO FOCUS",
        color: COLOR_SAGE_BRIGHT,
        text_size: 20,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V
      });

      // Active Focus Card (x: 40..440, y: 58..184)
      createWidget(widget.FILL_RECT, {
        x: 40,
        y: 58,
        w: 400,
        h: 126,
        radius: 28,
        color: COLOR_CARD
      });

      this.state.widgets.focusTitleText = createWidget(widget.TEXT, {
        x: 58,
        y: 66,
        w: 364,
        h: 78,
        text: this.state.focusTitle,
        color: COLOR_PAPER,
        text_size: 24,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        text_style: text_style.WRAP
      });

      this.state.widgets.focusMetaText = createWidget(widget.TEXT, {
        x: 58,
        y: 146,
        w: 364,
        h: 28,
        text: this.formatQueueCount(this.state.focusCount),
        color: COLOR_MUTED,
        text_size: 18,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V
      });

      // Row 1 Buttons: [ ✓ Done ] and [ +15m Snooze ] (y: 196, h: 64)
      createWidget(widget.BUTTON, {
        x: 44,
        y: 196,
        w: 190,
        h: 64,
        radius: 32,
        normal_color: COLOR_SAGE,
        press_color: COLOR_SAGE_BRIGHT,
        text: "✓ Done",
        text_size: 22,
        color: COLOR_PAPER,
        click_func: () => this.handleFocusAction("done")
      });

      createWidget(widget.BUTTON, {
        x: 246,
        y: 196,
        w: 190,
        h: 64,
        radius: 32,
        normal_color: COLOR_CARD,
        press_color: COLOR_AMBER,
        text: "+15m Snooze",
        text_size: 22,
        color: COLOR_PAPER,
        click_func: () => this.handleFocusAction("snooze_15m")
      });

      // Primary Capture CTA: [ + Voice / Keyboard Idea ] (y: 272, h: 68)
      createWidget(widget.BUTTON, {
        x: 44,
        y: 272,
        w: 392,
        h: 68,
        radius: 34,
        normal_color: COLOR_SAGE_BRIGHT,
        press_color: COLOR_SAGE,
        text: "+ Voice / Keyboard Capture",
        text_size: 22,
        color: COLOR_PAPER,
        click_func: () => this.openSystemDictationKeyboard("")
      });

      // Quick 1-Tap Preset Chips (2x2 compact grid at bottom of round screen)
      createWidget(widget.BUTTON, {
        x: 64,
        y: 352,
        w: 170,
        h: 48,
        radius: 24,
        normal_color: COLOR_CARD,
        press_color: COLOR_SAGE,
        text: "Call back...",
        text_size: 18,
        color: COLOR_MUTED,
        click_func: () => this.openSystemDictationKeyboard(this.state.presets[0])
      });

      createWidget(widget.BUTTON, {
        x: 246,
        y: 352,
        w: 170,
        h: 48,
        radius: 24,
        normal_color: COLOR_CARD,
        press_color: COLOR_SAGE,
        text: "Buy / Order...",
        text_size: 18,
        color: COLOR_MUTED,
        click_func: () => this.openSystemDictationKeyboard(this.state.presets[1])
      });

      createWidget(widget.BUTTON, {
        x: 110,
        y: 410,
        w: 260,
        h: 44,
        radius: 22,
        normal_color: COLOR_CARD,
        press_color: COLOR_SAGE,
        text: "↻ Sync & Flush Queue",
        text_size: 17,
        color: COLOR_MUTED,
        click_func: () => {
          this.pulseHaptic();
          this.flushOfflineQueue();
          this.refreshFocus();
        }
      });

      // On launch: flush any offline wrist captures and fetch current focus
      this.flushOfflineQueue();
      this.refreshFocus();
    },

    formatQueueCount(count) {
      const pendingOffline = this.getOfflineQueue().length;
      const offlineSuffix = pendingOffline > 0 ? ` • ${pendingOffline} queued offline` : "";
      if (!count || count <= 1) return `1 active focus task${offlineSuffix}`;
      return `+${count - 1} hidden in queue${offlineSuffix}`;
    },

    pulseHaptic() {
      try {
        vibrator.stop();
        vibrator.setMode(VIBRATOR_SCENE_SHORT_LIGHT);
        vibrator.start();
      } catch (e) {}
    },

    updateFocusUI(title, count) {
      this.state.focusTitle = title || "All clear — tap + to capture";
      this.state.focusCount = Number(count || 0);
      localStorage.setItem("focus_title", this.state.focusTitle);
      localStorage.setItem("focus_count", String(this.state.focusCount));

      if (this.state.widgets.focusTitleText) {
        this.state.widgets.focusTitleText.setProperty(prop.TEXT, this.state.focusTitle);
      }
      if (this.state.widgets.focusMetaText) {
        this.state.widgets.focusMetaText.setProperty(
          prop.TEXT,
          this.formatQueueCount(this.state.focusCount)
        );
      }
    },

    openSystemDictationKeyboard(prefixText = "") {
      this.pulseHaptic();
      createKeyboard({
        inputType: inputType.CHAR,
        text: prefixText,
        onComplete: (_, result) => {
          deleteKeyboard();
          const captured = (result && result.data ? String(result.data) : "").trim();
          if (captured.length > 0) {
            this.sendCapture(captured);
          }
        },
        onCancel: () => {
          deleteKeyboard();
        }
      });
    },

    refreshFocus() {
      this.request({
        method: "GET_FOCUS"
      })
        .then((res) => {
          if (res && res.ok) {
            if (Array.isArray(res.presets) && res.presets.length >= 2) {
              this.state.presets = res.presets;
            }
            this.updateFocusUI(res.title, res.count);
          } else if (res && res.error === "MISSING_TOKEN") {
            this.updateFocusUI("Paste mdt1_ token in Zepp App Settings", 0);
          }
        })
        .catch(() => {});
    },

    handleFocusAction(action) {
      this.pulseHaptic();
      this.updateFocusUI(action === "done" ? "Completing task..." : "Snoozing +15m...", this.state.focusCount);

      this.request({
        method: "FOCUS_ACTION",
        params: { action }
      })
        .then((res) => {
          if (res && res.ok) {
            this.pulseHaptic();
            showToast({ content: action === "done" ? "Marked Done!" : "Snoozed 15m" });
            this.updateFocusUI(res.title, res.count);
          } else {
            showToast({ content: "Phone offline — try again" });
            this.refreshFocus();
          }
        })
        .catch(() => {
          showToast({ content: "BLE offline" });
        });
    },

    sendCapture(text) {
      const item = {
        clientId: `watch_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        text,
        capturedAt: new Date().toISOString()
      };

      this.request({
        method: "CAPTURE_TEXT",
        params: item
      })
        .then((res) => {
          if (res && res.ok) {
            this.pulseHaptic();
            showToast({ content: "Captured to Memento!" });
            if (res.focus && res.focus.title) {
              this.updateFocusUI(res.focus.title, res.focus.count);
            }
          } else {
            this.enqueueOffline(item);
            showToast({ content: "Saved to watch offline queue" });
          }
        })
        .catch(() => {
          this.enqueueOffline(item);
          showToast({ content: "Saved offline on watch" });
        });
    },

    getOfflineQueue() {
      try {
        const raw = localStorage.getItem("offline_captures");
        return raw ? JSON.parse(raw) : [];
      } catch (e) {
        return [];
      }
    },

    enqueueOffline(item) {
      const q = this.getOfflineQueue();
      q.push(item);
      localStorage.setItem("offline_captures", JSON.stringify(q.slice(-50)));
      this.updateFocusUI(this.state.focusTitle, this.state.focusCount);
    },

    flushOfflineQueue() {
      const q = this.getOfflineQueue();
      if (q.length === 0) return;

      this.request({
        method: "FLUSH_OFFLINE_QUEUE",
        params: { items: q }
      })
        .then((res) => {
          if (res && res.ok) {
            localStorage.setItem("offline_captures", "[]");
            showToast({ content: `Synced ${q.length} queued note(s)` });
            this.updateFocusUI(this.state.focusTitle, this.state.focusCount);
          }
        })
        .catch(() => {});
    }
  })
);
