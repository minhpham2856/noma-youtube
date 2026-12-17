(() => {
  const selectors = {
    video: "#player",
    comments: "ytd-comments#comments",
    description: "ytd-watch-metadata",
    recommended: "#related"
  };
  let settings = gridSettings.normalize();
  let watch = null;
  let mounted = new Map();
  let pendingFrame = 0;
  let navigating = false;
  let controls;
  let drag;
  let discussionChoice;
  let discussionVideo;
  let engagement;
  let collapsedEngagement;
  let player;
  let playerSlot;
  let playerResizeFrame = 0;
  const axes = {
    columns: { label: "Resize columns", direction: "vertical", minimum: 200 },
    left: { label: "Resize left panels", direction: "horizontal", minimum: 135 },
    right: { label: "Resize right panels", direction: "horizontal", minimum: 135 }
  };
  const panelControls = new Map();
  const dividers = new Map();
  const expandedPanels = new Set();
  const engagementSelector = "ytd-engagement-panel-section-list-renderer";
  const topLevelEngagement = engagementSelector + ":not(" + engagementSelector + " *)";
  const expandedVisibility = "ENGAGEMENT_PANEL_VISIBILITY_EXPANDED";
  const chatTeaserSelector = "#teaser-carousel yt-video-metadata-carousel-view-model[aria-label='Live chat']";
  let chatOpenAttempts = new WeakSet();
  const watchObserver = new MutationObserver(onWatchChanges);
  const pageObserver = new MutationObserver(schedule);
  const playerObserver = new ResizeObserver(schedulePlayerResize);

  function schedulePlayerResize() {
    if (playerResizeFrame) return;
    playerResizeFrame = requestAnimationFrame(() => {
      playerResizeFrame = 0;
      if (player?.isConnected && player.clientWidth && player.clientHeight) window.dispatchEvent(new Event("resize"));
    });
  }

  function observePlayer(next, slot) {
    if (next !== player) {
      playerObserver.disconnect();
      player = next;
      if (player) playerObserver.observe(player);
    }
    if (slot !== playerSlot) {
      playerSlot = slot;
      if (player) schedulePlayerResize();
    }
  }

  function makeElement(tag, className) {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  }

  function positionOf(axis, divider) {
    const area = controls.getBoundingClientRect();
    const handle = divider.getBoundingClientRect();
    const columns = axis === "columns";
    const gap = columns ? handle.width : handle.height;
    const space = (columns ? area.width : area.height) - gap;
    const offset = columns ? handle.left - area.left : handle.top - area.top;
    return { space, offset, min: Math.min(axes[axis].minimum, .4 * space) };
  }

  function dragRatio({ space, min }, offset) {
    return space > 0 ? Math.round(1000 * Math.max(min, Math.min(space - min, offset)) / space) / 1000 : .5;
  }

  function coordinate(axis, event) {
    return axis === "columns" ? event.clientX : event.clientY;
  }

  function persist(name, value) {
    update({ [name]: value });
    return gridSettings.save(name, value).catch(() => gridSettings.load().then(update, schedule));
  }

  function resizeWithPointer(axis, divider) {
    divider.addEventListener("pointerdown", event => {
      if (event.button !== 0 || drag) return;
      const geometry = positionOf(axis, divider);
      drag = { axis, geometry, start: coordinate(axis, event), id: event.pointerId };
      divider.setPointerCapture(event.pointerId);
      divider.focus({ preventScroll: true });
    });
    divider.addEventListener("pointermove", event => {
      if (drag?.axis !== axis || drag.id !== event.pointerId) return;
      const delta = coordinate(axis, event) - drag.start;
      if (delta || drag.ratio !== undefined) {
        drag.ratio = dragRatio(drag.geometry, drag.geometry.offset + delta);
        schedule();
      }
    });
    divider.addEventListener("pointerup", event => {
      if (drag?.axis !== axis || drag.id !== event.pointerId) return;
      const { ratio } = drag;
      drag = undefined;
      if (ratio !== undefined) persist("sizes", { ...settings.sizes, [axis]: ratio });
    });
    divider.addEventListener("lostpointercapture", event => {
      if (drag?.axis !== axis || drag.id !== event.pointerId) return;
      drag = undefined;
      schedule();
    });
  }

  function resizeWithKeyboard(axis, divider) {
    const keys = axis === "columns" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
    divider.addEventListener("keydown", event => {
      if (![...keys, "Home", "End"].includes(event.key)) return;
      const geometry = positionOf(axis, divider);
      const offset = event.key === "Home" ? 0 : event.key === "End" ? geometry.space
        : geometry.offset + (event.key === keys[0] ? -24 : 24);
      event.preventDefault();
      event.stopPropagation();
      persist("sizes", { ...settings.sizes, [axis]: dragRatio(geometry, offset) });
    });
  }

  function makeDiscussionTabs() {
    const group = makeElement("div", "watch-grid-discussion-tabs");
    group.hidden = true;
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Discussion");
    const buttons = new Map();
    for (const [kind, label] of [["chat", "Live chat"], ["comments", "Comments"]]) {
      const button = makeElement("button", "watch-grid-discussion-tab");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", () => {
        discussionChoice = kind;
        schedule();
      });
      buttons.set(kind, button);
      group.append(button);
    }
    return { group, buttons };
  }

  function mountControls() {
    controls = makeElement("div", "watch-grid-controls");
    for (const [panel, label] of Object.entries(gridSettings.panels)) {
      const overlay = makeElement("div", "watch-grid-panel-controls");
      const title = makeElement("span", "watch-grid-title");
      title.textContent = label;
      const button = makeElement("button", "watch-grid-toggle");
      button.type = "button";
      button.addEventListener("click", () => {
        if (panel === "recommended" && engagement) {
          collapsedEngagement = collapsedEngagement === engagement ? undefined : engagement;
          schedule();
        } else {
          persist("collapsed", { ...settings.collapsed, [panel]: !settings.collapsed[panel] });
        }
      });
      overlay.append(title);
      const tabs = panel === "comments" ? makeDiscussionTabs() : undefined;
      if (tabs) overlay.append(tabs.group);
      overlay.append(button);
      controls.append(overlay);
      panelControls.set(panel, { overlay, title, button, tabs });
    }
    for (const [axis, { label, direction }] of Object.entries(axes)) {
      const divider = makeElement("div", "watch-grid-divider");
      divider.dataset.watchGridAxis = axis;
      divider.tabIndex = 0;
      divider.setAttribute("role", "separator");
      divider.setAttribute("aria-label", label);
      divider.setAttribute("aria-orientation", direction);
      divider.setAttribute("aria-valuemin", "0");
      divider.setAttribute("aria-valuemax", "100");
      divider.title = label;
      resizeWithPointer(axis, divider);
      resizeWithKeyboard(axis, divider);
      controls.append(divider);
      dividers.set(axis, divider);
    }
    watch.append(controls);
  }

  function detachPanel(panel) {
    panel.removeAttribute("data-watch-grid-panel");
    panel.removeAttribute("data-watch-grid-slot");
    panel.removeAttribute("data-watch-grid-collapsed");
  }

  function unmount() {
    observePlayer(undefined, undefined);
    cancelAnimationFrame(playerResizeFrame);
    playerResizeFrame = 0;
    watch?.removeAttribute("data-watch-grid");
    watch?.removeAttribute("data-watch-grid-collapsed-slots");
    for (const axis of Object.keys(axes)) watch?.style.removeProperty("--watch-grid-size-" + axis);
    watch?.querySelector(":scope > .watch-grid-no-comments")?.remove();
    watch?.removeAttribute("data-watch-grid-chat-available");
    for (const panel of mounted.values()) detachPanel(panel);
    mounted = new Map();
    drag = undefined;
    controls?.remove();
    controls = undefined;
    engagement = undefined;
    collapsedEngagement = undefined;
    panelControls.clear();
    dividers.clear();
  }

  function drawControls(hasDiscussionTabs, selectedDiscussion) {
    if (!controls?.isConnected) mountControls();
    const collapsedSlots = [];
    for (const [name, panel] of mounted) {
      const { overlay, title, button, tabs } = panelControls.get(name);
      const slot = settings.layout[name];
      const isEngagement = panel === engagement;
      const collapsed = isEngagement ? panel === collapsedEngagement : settings.collapsed[name];
      const label = isEngagement ? "Details" : selectedDiscussion === "chat" && name === "comments" ? "Live chat" : gridSettings.panels[name];
      if (title.textContent !== label) title.textContent = label;
      title.hidden = !collapsed;
      if (tabs) {
        tabs.group.hidden = !hasDiscussionTabs || collapsed;
        for (const [kind, tab] of tabs.buttons) tab.setAttribute("aria-pressed", String(selectedDiscussion === kind));
      }
      if (panel.dataset.watchGridPanel !== name) panel.dataset.watchGridPanel = name;
      for (const node of [panel, overlay]) {
        if (node.dataset.watchGridSlot !== slot) node.dataset.watchGridSlot = slot;
        node.toggleAttribute("data-watch-grid-collapsed", collapsed);
      }
      if (collapsed) collapsedSlots.push(slot);
      const action = (collapsed ? "Expand " : "Collapse ") + label;
      button.title = action;
      button.setAttribute("aria-label", action);
      button.setAttribute("aria-expanded", String(!collapsed));
    }
    watch.dataset.watchGridCollapsedSlots = collapsedSlots.join(" ");
    for (const [axis, divider] of dividers) {
      const value = (drag?.axis === axis ? drag.ratio : undefined) ?? settings.sizes[axis];
      watch.style.setProperty("--watch-grid-size-" + axis, value);
      divider.setAttribute("aria-valuenow", String(Math.round(value * 100)));
      divider.toggleAttribute("data-watch-grid-dragging", drag?.axis === axis);
    }
    watch.toggleAttribute("data-watch-grid", true);
    observePlayer(mounted.get("video").querySelector("#movie_player"), settings.layout.video);
  }

  function selectDiscussion(comments) {
    const chat = watch.querySelector("ytd-live-chat-frame#chat");
    const iframe = chat?.querySelector("iframe");
    const frameUrl = [iframe?.contentDocument?.location?.pathname, iframe?.getAttribute("src")].find(url => url?.includes("/live_chat"));
    const showButton = chat?.querySelector("#show-hide-button:not([hidden]) :is(button, [role='button'])");
    const canShowChat = chat?.hasAttribute("collapsed") && showButton && !showButton.disabled && showButton.getAttribute("aria-disabled") !== "true";
    const teaser = watch.querySelector(chatTeaserSelector);
    const teaserButton = teaser?.querySelector("button");
    const teaserControl = teaserButton ?? teaser;
    const canOpenTeaser = teaserControl && !teaserControl.disabled && teaserControl.getAttribute("aria-disabled") !== "true";
    const hasComments = Boolean(comments && !comments.hidden &&
      (watch.hasAttribute("response-has-comments") || comments.querySelector("ytd-comments-header-renderer, ytd-comment-thread-renderer")));
    const replay = chat?.hasAttribute("is-replay") || frameUrl?.includes("/live_chat_replay");
    const ready = Boolean(frameUrl && !chat.hasAttribute("collapsed") && !chat.hasAttribute("hidden") && !chat.hasAttribute("hide-chat-frame"));
    const fallback = { selected: "comments", node: comments?.hidden ? undefined : comments, hasTabs: false };
    watch.toggleAttribute("data-watch-grid-chat-available", ready);
    if (!ready && !canShowChat && !canOpenTeaser) return fallback;

    const hasTabs = hasComments;
    const selected = hasTabs ? discussionChoice ?? (replay ? "comments" : "chat") : "chat";
    if (ready) {
      if (showButton) chatOpenAttempts.delete(showButton);
    } else if (selected === "chat" && !settings.collapsed.comments) {
      const button = canShowChat ? showButton : canOpenTeaser ? teaserControl : undefined;
      if (button && !chatOpenAttempts.has(button)) {
        chatOpenAttempts.add(button);
        if (button === showButton) {
          const attempts = chatOpenAttempts;
          setTimeout(() => {
            if (attempts === chatOpenAttempts && watch?.hasAttribute("data-watch-grid") && button.isConnected &&
                chat.hasAttribute("collapsed") && !settings.collapsed.comments && discussionChoice !== "comments" &&
                !button.disabled && button.getAttribute("aria-disabled") !== "true") button.click();
            else attempts.delete(button);
          }, 200);
        } else {
          button.click();
        }
      }
    }
    return { selected, node: selected === "chat" ? ready && chat : comments, hasTabs };
  }

  function onWatchChanges(records) {
    if (!navigating) {
      for (const { target, attributeName, oldValue, addedNodes } of records) {
        if ((attributeName === "visibility" && oldValue !== expandedVisibility || attributeName === "hidden" && oldValue !== null) && isExpandedPanel(target)) {
          prioritizeEngagement(target);
        }
        for (const node of addedNodes) {
          if (isExpandedPanel(node)) expandedPanels.add(node);
          for (const panel of node.querySelectorAll?.(engagementSelector) ?? []) {
            if (isExpandedPanel(panel)) expandedPanels.add(panel);
          }
        }
      }
    }
    schedule();
  }

  function prioritizeEngagement(panel) {
    expandedPanels.delete(panel);
    expandedPanels.add(panel);
    collapsedEngagement = undefined;
  }

  function onEngagementAction(event) {
    if (navigating || !watch?.hasAttribute("data-watch-grid") ||
        event.detail?.actionName !== "yt-engagement-panel-visible-changed" ||
        event.detail.args?.[1] !== expandedVisibility) return;
    const panel = event.composedPath().find(node => node.matches?.(topLevelEngagement));
    if (!panel || !watch.contains(panel)) return;
    onWatchChanges(watchObserver.takeRecords());
    prioritizeEngagement(panel);
  }

  function isExpandedPanel(panel) {
    return panel.matches?.(topLevelEngagement + ":not([hidden])") &&
      watch.contains(panel) && panel.getAttribute("visibility") === expandedVisibility;
  }

  function openEngagementPanel() {
    for (const panel of expandedPanels) if (!isExpandedPanel(panel)) expandedPanels.delete(panel);
    const existing = Array.from(watch.querySelectorAll(topLevelEngagement)).filter(isExpandedPanel);
    const order = [...existing.filter(panel => !expandedPanels.has(panel)), ...expandedPanels];
    expandedPanels.clear();
    for (const panel of order) expandedPanels.add(panel);
    return order.at(-1);
  }

  function render() {
    if (navigating) return;
    const isWatchPage = location.pathname === "/watch";
    const next = isWatchPage ? document.querySelector("ytd-watch-flexy:not([hidden])") : null;
    if (next !== watch) {
      unmount();
      watchObserver.disconnect();
      watch = next;
      discussionVideo = undefined;
      expandedPanels.clear();
      if (watch) {
        watchObserver.observe(watch, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeOldValue: true,
          attributeFilter: ["fullscreen", "theater", "hidden", "is-two-columns_", "video-id", "response-has-comments", "collapsed", "hide-chat-frame", "is-replay", "visibility", "src", "disabled", "aria-disabled"]
        });
      }
    }
    pageObserver.disconnect();
    if (watch) pageObserver.observe(watch.parentElement, { childList: true });
    else if (isWatchPage) pageObserver.observe(document.body, { childList: true, subtree: true });
    if (!watch) return;
    if (document.fullscreenElement || watch.hasAttribute("fullscreen") || watch.hasAttribute("theater")) {
      unmount();
      return;
    }

    const nextPanels = new Map(Object.entries(selectors).map(([name, selector]) => [name, watch.querySelector(selector)]));
    if (["video", "description", "recommended"].some(name => !nextPanels.get(name))) {
      unmount();
      return;
    }

    const video = watch.getAttribute("video-id");
    if (video !== discussionVideo) {
      discussionVideo = video;
      discussionChoice = undefined;
      chatOpenAttempts = new WeakSet();
    }
    const discussion = selectDiscussion(nextPanels.get("comments"));
    nextPanels.set("comments", discussion.node);
    engagement = openEngagementPanel();
    if (collapsedEngagement !== engagement) collapsedEngagement = undefined;
    if (engagement) nextPanels.set("recommended", engagement);

    if (!nextPanels.get("comments")) {
      let placeholder = watch.querySelector(":scope > .watch-grid-no-comments");
      if (!placeholder) {
        placeholder = document.createElement("div");
        placeholder.className = "watch-grid-no-comments";
        watch.append(placeholder);
      }
      const message = discussion.selected === "chat" ? "Waiting for live chat…" : "Comments aren’t available for this video.";
      if (placeholder.textContent !== message) placeholder.textContent = message;
      nextPanels.set("comments", placeholder);
    } else {
      watch.querySelector(":scope > .watch-grid-no-comments")?.remove();
    }

    for (const [name, panel] of mounted) if (panel !== nextPanels.get(name)) detachPanel(panel);
    mounted = nextPanels;
    drawControls(discussion.hasTabs, discussion.selected);
  }

  function schedule() {
    if (pendingFrame) return;
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = 0;
      render();
    });
  }

  function update(patch) {
    settings = gridSettings.normalize({ ...settings, ...patch });
    schedule();
  }

  document.addEventListener("yt-navigate-start", () => {
    navigating = true;
    discussionChoice = undefined;
    expandedPanels.clear();
    unmount();
  }, true);
  document.addEventListener("yt-navigate-finish", () => {
    navigating = false;
    schedule();
  });
  document.addEventListener("fullscreenchange", schedule);
  document.addEventListener("yt-action", onEngagementAction, true);
  document.addEventListener("load", ({ target }) => {
    if (target.matches?.("ytd-live-chat-frame iframe")) schedule();
  }, true);
  gridSettings.subscribe(update);
  gridSettings.load().then(update, schedule);
  schedule();
})();
