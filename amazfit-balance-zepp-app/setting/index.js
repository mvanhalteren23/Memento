AppSettingsPage({
  build(props) {
    const token = props.settingsStorage.getItem("memento_token") || "";
    const baseUrl =
      props.settingsStorage.getItem("memento_base_url") ||
      "https://memento-matts-projects-b6f720bc.vercel.app";
    const preset1 = props.settingsStorage.getItem("preset_1") || "Call back: ";
    const preset2 = props.settingsStorage.getItem("preset_2") || "Buy / Order: ";

    return View(
      {
        style: {
          padding: "16px",
          backgroundColor: "#F6F3EE",
          minHeight: "100vh",
          color: "#1F2A26",
          fontFamily: "sans-serif"
        }
      },
      [
        Text(
          {
            style: {
              fontSize: "20px",
              fontWeight: "bold",
              color: "#2F6B5A",
              marginBottom: "8px"
            }
          },
          "Memento — Amazfit Balance Link"
        ),
        Text(
          {
            style: {
              fontSize: "13px",
              color: "#6B746F",
              marginBottom: "16px"
            }
          },
          "Paste your mdt1_... device token (or full memento://link?token=... URL) from Memento Settings."
        ),
        TextInput({
          label: "Memento Device Token (mdt1_...)",
          placeholder: "mdt1_...",
          value: token,
          onChange: (val) => {
            props.settingsStorage.setItem("memento_token", val.trim());
          }
        }),
        TextInput({
          label: "Memento Vercel URL",
          placeholder: "https://memento-matts-projects-b6f720bc.vercel.app",
          value: baseUrl,
          onChange: (val) => {
            props.settingsStorage.setItem("memento_base_url", val.trim());
          }
        }),
        TextInput({
          label: "Quick Preset Button 1 Prefix",
          value: preset1,
          onChange: (val) => {
            props.settingsStorage.setItem("preset_1", val);
          }
        }),
        TextInput({
          label: "Quick Preset Button 2 Prefix",
          value: preset2,
          onChange: (val) => {
            props.settingsStorage.setItem("preset_2", val);
          }
        })
      ]
    );
  }
});
