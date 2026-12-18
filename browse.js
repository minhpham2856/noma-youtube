(() => {
  let settings = gridSettings.normalize();
  const tintCache = new Map();
  const searchCard = ":is(ytd-item-section-renderer, ytd-vertical-list-renderer) > :is(#contents, #items) > ytd-video-renderer";
  const playlistCard = 'ytd-browse[page-subtype="playlist"] yt-item-section-renderer > #contents > div > yt-lockup-view-model';
  const attributedByline = `${searchCard} #channel-info > #attributed-channel-name`;
  const bylineBadges = "[data-video-grid-byline-badges]";
  let search;
  const bylineObserver = new MutationObserver(records => {
    const bylines = new Set();
    for (const { target, addedNodes, removedNodes } of records) {
      const text = target.closest?.(`${attributedByline} > yt-text-view-model`);
      if (text) bylines.add(text.parentElement);
      if (target.matches?.(attributedByline) &&
          [...addedNodes, ...removedNodes].some(node => node.localName === "yt-text-view-model")) {
        bylines.add(target);
      }
      for (const node of addedNodes) {
        if (node.matches?.(attributedByline)) bylines.add(node);
        node.querySelectorAll?.(attributedByline).forEach(byline => bylines.add(byline));
      }
    }
    for (const byline of bylines) {
      if (search?.contains(byline)) syncBylineBadges(byline);
    }
  });

  function syncBylineBadges(byline) {
    const existing = byline.querySelector(`:scope > ${bylineBadges}`);
    const icons = byline.querySelectorAll(":scope > yt-text-view-model .ytAttributedStringImageElement svg");
    if (!icons.length) {
      existing?.remove();
      return;
    }
    const group = existing || document.createElement("span");
    group.dataset.videoGridBylineBadges = "";
    group.setAttribute("aria-hidden", "true");
    group.replaceChildren(...Array.from(icons, icon => icon.cloneNode(true)));
    if (!existing) byline.append(group);
  }

  function watchSearchBylines() {
    const next = settings.grid.enabled && location.pathname === "/results" ? document.querySelector("ytd-search") : null;
    if (search === next) return;
    bylineObserver.disconnect();
    search = next;
    if (!search) return;
    search.querySelectorAll(attributedByline).forEach(syncBylineBadges);
    bylineObserver.observe(search, { childList: true, subtree: true });
  }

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
    const card = event.target.closest?.(`ytd-search ${searchCard}, ${playlistCard}`);
    if (!card) return;
    const image = card.querySelector(":is(ytd-thumbnail, .ytLockupViewModelContentImage) img");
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
    watchSearchBylines();
  }
  function update(patch) {
    settings = gridSettings.normalize({ ...settings, ...patch });
    apply();
  }
  document.addEventListener("yt-navigate-finish", watchSearchBylines);
  gridSettings.subscribe(update);
  gridSettings.load().then(update, apply);
})();
