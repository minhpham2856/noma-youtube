const gridSettings = (() => {
  const keys = { layout: "watchGrid", sizes: "watchGridSizes", collapsed: "watchGridCollapsed", grid: "watchGridBrowse" };
  const panels = {
    video: "Video",
    comments: "Comments",
    description: "Description",
    recommended: "Recommended videos"
  };
  const slots = {
    "top-left": "Top left",
    "top-right": "Top right",
    "bottom-left": "Bottom left",
    "bottom-right": "Bottom right"
  };
  const defaults = Object.fromEntries(Object.keys(panels).map((panel, index) => [panel, Object.keys(slots)[index]]));
  const defaultSizes = { columns: .5, left: .5, right: .5 };

  function normalize(value) {
    const layout = value?.layout;
    const assigned = Object.keys(panels).map(panel => layout?.[panel]);
    return {
      layout: assigned.every(slot => Object.hasOwn(slots, slot)) && new Set(assigned).size === assigned.length
        ? Object.fromEntries(Object.keys(panels).map(panel => [panel, layout[panel]]))
        : { ...defaults },
      sizes: Object.fromEntries(Object.entries(defaultSizes).map(([axis, fallback]) => {
        const size = value?.sizes?.[axis];
        return [axis, Number.isFinite(size) ? Math.max(0, Math.min(1, size)) : fallback];
      })),
      collapsed: Object.fromEntries(Object.keys(panels).map(panel => [panel, value?.collapsed?.[panel] === true])),
      grid: {
        enabled: value?.grid?.enabled !== false,
        columns: Number.isFinite(value?.grid?.columns) ? Math.min(6, Math.max(2, Math.round(value.grid.columns))) : 4
      }
    };
  }

  function assign(layout, panel, slot) {
    const displaced = Object.keys(panels).find(candidate => layout[candidate] === slot);
    return { ...layout, [displaced]: layout[panel], [panel]: slot };
  }

  function subscribe(listener) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "sync") return;
      const patch = Object.fromEntries(Object.entries(keys)
        .filter(([, key]) => Object.hasOwn(changes, key))
        .map(([name, key]) => [name, name === "layout" ? changes[key].newValue?.layout : changes[key].newValue]));
      if (Object.keys(patch).length) listener(patch);
    });
  }

  async function load() {
    const values = await chrome.storage.sync.get(Object.values(keys));
    return normalize({
      layout: values[keys.layout]?.layout,
      sizes: values[keys.sizes],
      collapsed: values[keys.collapsed],
      grid: values[keys.grid]
    });
  }

  function save(name, value) {
    return chrome.storage.sync.set({ [keys[name]]: name === "layout" ? { layout: value } : value });
  }

  return { panels, slots, defaultSizes, normalize, assign, subscribe, load, save };
})();
