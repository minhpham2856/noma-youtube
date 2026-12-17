(() => {
  let settings = gridSettings.normalize();
  const tintCache = new Map();

  function sampleTint(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 16;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0, 16, 16);
        try {
          const data = context.getImageData(0, 0, 16, 16).data;
          let r = 0, g = 0, b = 0;
          for (let i = 0; i < data.length; i += 4) {
            r += data[i];
            g += data[i + 1];
            b += data[i + 2];
          }
          const pixels = data.length / 4;
          resolve(`rgb(${Math.round(r / pixels)} ${Math.round(g / pixels)} ${Math.round(b / pixels)})`);
        } catch {
          reject();
        }
      };
      image.onerror = reject;
      image.src = src;
    });
  }

  document.addEventListener("pointerover", event => {
    if (!settings.grid.enabled) return;
    const card = event.target.closest?.("ytd-search ytd-item-section-renderer > #contents > ytd-video-renderer");
    if (!card) return;
    const image = card.querySelector("ytd-thumbnail img");
    const src = image?.currentSrc || image?.src;
    if (!src || card.dataset.videoGridTint === src) return;
    const applyTint = color => {
      card.style.setProperty("--video-grid-hover", color);
      card.dataset.videoGridTint = src;
    };
    if (tintCache.has(src)) {
      applyTint(tintCache.get(src));
    } else {
      sampleTint(src).then(color => {
        tintCache.set(src, color);
        if ((image.currentSrc || image.src) === src) applyTint(color);
      }, () => {});
    }
  }, true);

  function apply() {
    document.documentElement.toggleAttribute("data-video-grid", settings.grid.enabled);
    document.documentElement.style.setProperty("--video-grid-columns", settings.grid.columns);
  }
  function update(patch) {
    settings = gridSettings.normalize({ ...settings, ...patch });
    apply();
  }
  gridSettings.subscribe(update);
  gridSettings.load().then(update, apply);
})();
