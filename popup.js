(() => {
  const form = document.querySelector("form");
  const layout = document.querySelector("#layout");
  const sizes = document.querySelector("#sizes");
  const reset = document.querySelector("#reset-sizes");
  const browse = document.querySelector("#browse");
  const gridEnabled = document.querySelector("#grid-enabled");
  const gridColumns = document.querySelector("#grid-columns");
  const status = document.querySelector("#status");
  const fields = new Map();
  let settings;

  for (const [panel, name] of Object.entries(gridSettings.panels)) {
    const label = document.createElement("label");
    const text = document.createElement("span");
    const select = document.createElement("select");
    text.textContent = name;
    select.name = panel;
    for (const [slot, slotName] of Object.entries(gridSettings.slots)) {
      select.add(new Option(slotName, slot));
    }
    label.append(text, select);
    layout.append(label);
    fields.set(panel, select);
  }

  function render(value) {
    settings = value;
    for (const [panel, field] of fields) field.value = value.layout[panel];
    reset.disabled = Object.keys(gridSettings.defaultSizes).every(axis => value.sizes[axis] === gridSettings.defaultSizes[axis]);
    gridEnabled.checked = value.grid.enabled;
    gridColumns.value = String(value.grid.columns);
    gridColumns.disabled = !value.grid.enabled;
  }

  function disable(disabled) {
    layout.disabled = disabled;
    sizes.disabled = disabled;
    browse.disabled = disabled;
  }

  function error(message) {
    status.textContent = message;
    status.hidden = false;
  }

  async function save(name, value) {
    const previous = settings;
    status.hidden = true;
    disable(true);
    render({ ...settings, [name]: value });
    try {
      await gridSettings.save(name, value);
    } catch {
      render({ ...settings, [name]: previous[name] });
      error("Couldn’t save your settings. Try again.");
    } finally {
      disable(false);
    }
  }

  form.addEventListener("change", ({ target }) => {
    if (target === gridEnabled || target === gridColumns) {
      save("grid", { enabled: gridEnabled.checked, columns: Number(gridColumns.value) });
    } else {
      save("layout", gridSettings.assign(settings.layout, target.name, target.value));
    }
  });
  reset.addEventListener("click", () => save("sizes", gridSettings.defaultSizes));
  gridSettings.subscribe(patch => render(gridSettings.normalize({ ...settings, ...patch })));
  gridSettings.load().then(value => {
    render(value);
    disable(false);
  }, () => error("Couldn’t load your settings. Reopen this popup to try again."));
})();
