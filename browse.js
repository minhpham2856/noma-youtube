(() => {
  let settings = gridSettings.normalize();
  const tintCache = new Map();
  const searchCard = ":is(ytd-item-section-renderer, ytd-vertical-list-renderer) > :is(#contents, #items) > ytd-video-renderer";
  const playlistCard = 'ytd-browse[page-subtype="playlist"] yt-item-section-renderer > #contents > div > yt-lockup-view-model';
  const attributedByline = `${searchCard} #channel-info > #attributed-channel-name`;
  const bylineBadges = "[data-video-grid-byline-badges]";
  const shelfList = "ytd-shelf-renderer ytd-vertical-list-renderer";
  const shelves = new Map();
  const shelfSizes = new ResizeObserver(entries => {
    for (const { target } of entries) shelves.get(target)?.refresh();
  });
  let search;
  const searchObserver = new MutationObserver(records => {
    const bylines = new Set();
    const lists = new Set();
    for (const { target, addedNodes, removedNodes } of records) {
      const list = target.closest?.(shelfList);
      if (list && (target === list || target.closest("#more")?.parentElement === list ||
          target.matches("#items") && target.parentElement === list)) lists.add(list);
      const text = target.closest?.(`${attributedByline} > yt-text-view-model`);
      if (text) bylines.add(text.parentElement);
      if (target.matches?.(attributedByline) &&
          [...addedNodes, ...removedNodes].some(node => node.localName === "yt-text-view-model")) {
        bylines.add(target);
      }
      for (const node of addedNodes) {
        if (node.matches?.(shelfList)) lists.add(node);
        node.querySelectorAll?.(shelfList).forEach(list => lists.add(list));
        if (node.matches?.(attributedByline)) bylines.add(node);
        node.querySelectorAll?.(attributedByline).forEach(byline => bylines.add(byline));
      }
    }
    for (const byline of bylines) {
      if (search?.contains(byline)) syncBylineBadges(byline);
    }
    for (const list of shelves.keys()) {
      if (!search?.contains(list)) removeShelf(list);
    }
    for (const list of lists) {
      if (search?.contains(list)) syncShelf(list);
    }
  });

  function shelfButton(direction) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "video-grid-shelf-button";
    button.dataset.direction = direction;
    return button;
  }

  function removeShelf(list) {
    shelves.get(list).remove();
    shelves.delete(list);
    shelfSizes.unobserve(list);
  }

  function syncShelf(list) {
    const items = list.querySelector(":scope > #items");
    const existing = shelves.get(list);
    if (existing && existing.items === items) {
      existing.refresh();
      return;
    }
    if (existing) removeShelf(list);
    if (!items?.querySelector(":scope > ytd-video-renderer")) return;

    const previous = shelfButton("previous");
    const next = shelfButton("next");
    const nativeMore = () => list.querySelector(":scope > #more:not([hidden]) > [role='button']");
    const position = () => Math.abs(items.scrollLeft);
    const distance = () => items.scrollWidth - items.clientWidth;
    const scroll = amount => items.scrollBy({
      left: getComputedStyle(items).direction === "rtl" ? -amount : amount,
      behavior: "auto"
    });
    const label = (button, text, description) => {
      if (button.textContent !== text) button.textContent = text;
      button.setAttribute("aria-label", description);
      button.title = description;
    };
    const setAvailable = (button, available) => {
      button.hidden = !available && document.activeElement !== button;
      button.setAttribute("aria-disabled", String(!available));
    };
    function alignNext(showMore) {
      const lastCard = showMore && distance() <= 1 &&
        Array.from(items.children).findLast(card => card.matches("ytd-video-renderer") && card.offsetWidth);
      if (!lastCard) {
        next.style.removeProperty("--video-grid-shelf-next-inset");
        return;
      }
      const shelfBounds = list.getBoundingClientRect();
      const cardBounds = lastCard.getBoundingClientRect();
      const gap = getComputedStyle(list).direction === "rtl"
        ? cardBounds.left - shelfBounds.left
        : shelfBounds.right - cardBounds.right;
      const room = gap - next.offsetWidth;
      if (room >= 0) {
        const columnGap = parseFloat(getComputedStyle(items).columnGap);
        next.style.setProperty("--video-grid-shelf-next-inset", `${Math.max(0, room - columnGap)}px`);
      } else {
        next.style.removeProperty("--video-grid-shelf-next-inset");
      }
    }
    let revealFrom;
    function refresh() {
      const more = nativeMore();
      if (revealFrom !== undefined && !more) {
        const first = items.children[0];
        const revealed = items.children[revealFrom];
        revealFrom = undefined;
        if (first && revealed) {
          scroll(Math.abs(revealed.offsetLeft - first.offsetLeft) - position());
        }
      }
      const canScrollForward = distance() - position() > 1;
      const showMore = !canScrollForward && Boolean(more);
      const moreLabel = showMore ? more.getAttribute("aria-label") || more.textContent.trim() : "";
      const count = moreLabel?.match(/\p{Nd}+/u)?.[0];
      label(next, count ? `+${count}` : "›", moreLabel || "Scroll to more videos");
      next.toggleAttribute("data-show-more", showMore);
      setAvailable(previous, position() > 1);
      setAvailable(next, canScrollForward || showMore);
      alignNext(showMore);
    }
    function turn(direction) {
      const gap = parseFloat(getComputedStyle(items).columnGap);
      const padding = parseFloat(getComputedStyle(items).paddingInlineStart);
      scroll(direction * (items.clientWidth - 2 * padding + gap));
    }
    label(previous, "‹", "Scroll to previous videos");
    previous.addEventListener("click", () => {
      if (position() > 1) turn(-1);
    });
    next.addEventListener("click", () => {
      const canScrollForward = distance() - position() > 1;
      const more = nativeMore();
      if (canScrollForward) {
        turn(1);
      } else if (more) {
        revealFrom = items.childElementCount;
        more.click();
        refresh();
      }
    });
    for (const button of [previous, next]) button.addEventListener("blur", refresh);
    items.addEventListener("scroll", refresh);
    list.dataset.videoGridShelf = "";
    list.append(previous, next);
    shelves.set(list, { items, refresh, remove() {
      items.removeEventListener("scroll", refresh);
      previous.remove();
      next.remove();
      delete list.dataset.videoGridShelf;
    } });
    shelfSizes.observe(list);
    refresh();
  }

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

  function watchSearch() {
    const next = settings.grid.enabled && location.pathname === "/results" ? document.querySelector("ytd-search") : null;
    if (search === next) return;
    searchObserver.disconnect();
    for (const list of shelves.keys()) removeShelf(list);
    search = next;
    if (!search) return;
    search.querySelectorAll(attributedByline).forEach(syncBylineBadges);
    search.querySelectorAll(shelfList).forEach(syncShelf);
    searchObserver.observe(search, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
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
    watchSearch();
    for (const { refresh } of shelves.values()) refresh();
  }
  function update(patch) {
    settings = gridSettings.normalize({ ...settings, ...patch });
    apply();
  }
  document.addEventListener("yt-navigate-finish", watchSearch);
  gridSettings.subscribe(update);
  gridSettings.load().then(update, apply);
})();
