(() => {
  "use strict";

  const EXPANDED_BREAKPOINT = 680;
  let supportsDisplayTransition;

  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (
      typeof window === "undefined" ||
      !window.CSS ||
      !window.CSS.supports ||
      !window.CSS.supports("transition-behavior", "allow-discrete") ||
      !document.body
    ) {
      return false;
    }
    const probe = document.createElement("div");
    probe.style.cssText =
      "transition: display 1s allow-discrete !important; display: block;";
    document.body.appendChild(probe);
    window.getComputedStyle(probe).display;
    probe.style.display = "none";
    supportsDisplayTransition = window.getComputedStyle(probe).display === "block";
    probe.remove();
    return supportsDisplayTransition;
  }

  function supportsTopLayerExit() {
    return (
      typeof window !== "undefined" &&
      Boolean(window.CSS && window.CSS.supports && window.CSS.supports("overlay", "auto")) &&
      canTransitionDisplay()
    );
  }

  async function closeSheetAnimated(dialog) {
    if (!dialog || !dialog.open) return;
    if (!supportsTopLayerExit()) {
      dialog.setAttribute("data-closing", "");
      const animations = dialog.getAnimations ? dialog.getAnimations({ subtree: true }) : [];
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((resolve) => window.setTimeout(resolve, 600)),
        ]);
      }
      if (!dialog.hasAttribute("data-closing")) return;
      dialog.removeAttribute("data-closing");
    }
    if (dialog.open) {
      dialog.close();
    }
  }

  function bindClosedByFallback(dialog) {
    if ("closedBy" in HTMLDialogElement.prototype) return;
    const isOutside = (event) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };
    let pressedOutside = false;
    dialog.addEventListener("pointerdown", (event) => {
      pressedOutside = isOutside(event);
    });
    dialog.addEventListener("pointerup", (event) => {
      if (pressedOutside && isOutside(event)) {
        closeSheetAnimated(dialog);
      }
    });
  }

  function inferSwatchColor(variant) {
    if (variant && typeof variant.color === "string" && variant.color.trim()) {
      return variant.color.trim();
    }
    const label = String((variant && variant.title) || "").toLowerCase();
    const map = [
      ["oat", "#e8e1d5"],
      ["cream", "#efeae0"],
      ["ivory", "#ede6d8"],
      ["linen", "#d8ccba"],
      ["sand", "#d5c7b2"],
      ["beige", "#d6c8b4"],
      ["white", "#f8f7f4"],
      ["travertine", "#ddd3c2"],
      ["limestone", "#a9a093"],
      ["stone", "#b7b0a4"],
      ["oak", "#c29b70"],
      ["walnut", "#6e4e34"],
      ["bronze", "#4a3e35"],
      ["brass", "#b69864"],
      ["gold", "#c5a565"],
      ["black", "#1c1b1a"],
      ["charcoal", "#363532"],
      ["moss", "#4b6049"],
      ["sage", "#8c9a87"],
      ["green", "#3f5b49"],
      ["terracotta", "#b66d4b"],
      ["rust", "#a4573b"],
      ["navy", "#24344d"],
      ["blue", "#4b6584"],
      ["grey", "#9b9b98"],
      ["gray", "#9b9b98"],
    ];
    for (let i = 0; i < map.length; i++) {
      if (label.includes(map[i][0])) return map[i][1];
    }
    return "#d8d2c7";
  }

  function renderPriceContent(container, variant) {
    if (!container) return;
    container.replaceChildren();
    const price = variant && variant.price ? String(variant.price) : "";
    if (!price) return;
    container.appendChild(document.createTextNode(price));
    const compare = variant && variant.compare_at_price ? String(variant.compare_at_price) : "";
    if (compare && compare !== price) {
      container.appendChild(el("del", "slb-price-compare", compare));
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function initBlock(root) {
    if (!root || root.dataset.slbInit === "true") return;
    root.dataset.slbInit = "true";

    const dataScript = root.querySelector(".slb-data");
    if (!dataScript) return;

    let items = [];
    try {
      items = JSON.parse(dataScript.textContent || "[]");
    } catch {
      return;
    }
    if (!Array.isArray(items) || items.length === 0) return;

    const stage = root.querySelector(".slb-stage");
    const pinButtons = Array.from(root.querySelectorAll(".slb-pin"));
    const popover = root.querySelector(".slb-popover");
    const strip = root.querySelector(".slb-strip");
    const sheet = root.querySelector("dialog.slb-sheet");
    const sheetBody = sheet ? sheet.querySelector(".slb-sheet-body") : null;
    const dragHandle = sheet ? sheet.querySelector("[data-slb-drag-handle='true']") : null;

    let spotlight = stage ? stage.querySelector(".slb-spotlight") : null;
    if (stage && !spotlight) {
      spotlight = el("div", "slb-spotlight");
      spotlight.setAttribute("aria-hidden", "true");
      stage.insertBefore(spotlight, stage.querySelector(".slb-pins"));
    }

    const selectedVariants = items.map((item) => {
      const variants = Array.isArray(item.variants) ? item.variants : [];
      return (
        variants.find((v) => v.available) ||
        variants[0] || {
          id: item.variant_id || "",
          title: "",
          price: item.price || "",
          compare_at_price: item.compare_at_price || null,
          available: Boolean(item.available),
        }
      );
    });

    const itemHashes = new Set(
      items
        .map((it) => (typeof it.url === "string" && it.url.startsWith("#") ? it.url : ""))
        .filter(Boolean),
    );

    const isDemoCart = root.dataset.demoCart === "true";
    const layoutMode = root.dataset.layout || "adaptive";
    const useSplitRailWhenExpanded = layoutMode !== "popover" && Boolean(strip);
    let activeIndex = null;
    let lastActiveIndex = null;
    let isExpanded = false;
    const stripItems = [];

    function clearStaleHash() {
      if (typeof window === "undefined" || !window.location.hash) return;
      if (isDemoCart || itemHashes.has(window.location.hash)) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      }
    }

    function syncItemUI(index) {
      const item = items[index];
      const v = selectedVariants[index];
      if (!item || !v) return;
      const pinBtn = pinButtons[index];
      if (pinBtn) {
        const label = v.price ? `${item.title || ""} · ${v.price}` : item.title || "";
        pinBtn.setAttribute("aria-label", label);
        const whisper = pinBtn.querySelector(".slb-whisper");
        if (whisper) {
          whisper.textContent = v.price ? `${v.price} · ${item.title || ""}` : item.title || "";
        }
      }
      const entry = stripItems[index];
      if (entry && entry.priceEl) {
        renderPriceContent(entry.priceEl, v);
      }
    }

    pinButtons.forEach((btn, idx) => {
      const item = items[idx];
      const v = selectedVariants[idx];
      if (item && !btn.querySelector(".slb-whisper")) {
        const tag = el(
          "span",
          "slb-whisper",
          v && v.price ? `${v.price} · ${item.title}` : item.title || "",
        );
        tag.setAttribute("aria-hidden", "true");
        btn.appendChild(tag);
      }
      syncItemUI(idx);
      btn.addEventListener("pointermove", (event) => {
        if (event.pointerType !== "mouse") return;
        const rect = btn.getBoundingClientRect();
        const dx = ((event.clientX - (rect.left + rect.width / 2)) / rect.width) * 10;
        const dy = ((event.clientY - (rect.top + rect.height / 2)) / rect.height) * 10;
        btn.style.setProperty("--mag-x", `${Math.max(-5, Math.min(5, dx)).toFixed(1)}px`);
        btn.style.setProperty("--mag-y", `${Math.max(-5, Math.min(5, dy)).toFixed(1)}px`);
      });
      btn.addEventListener("pointerleave", () => {
        btn.style.setProperty("--mag-x", "0px");
        btn.style.setProperty("--mag-y", "0px");
      });
    });

    const labels = {
      add: root.dataset.i18nAdd || "Add to cart",
      adding: root.dataset.i18nAdding || "Adding...",
      added: root.dataset.i18nAdded || "Added to cart",
      error: root.dataset.i18nError || "Error",
      soldOut: root.dataset.i18nSoldout || "Sold out",
      view: root.dataset.i18nView || "View product",
      option: root.dataset.i18nOption || "Select option",
      close: root.dataset.i18nClose || "Close",
    };

    function buildPurchaseControls(index, priceTargetEl, autofocusPrimary = false) {
      const item = items[index];
      const controls = el("div", "slb-card-controls");
      const variants = Array.isArray(item.variants) ? item.variants : [];

      const addBtn = el("button", "slb-btn-primary");
      addBtn.type = "button";
      if (autofocusPrimary) {
        addBtn.setAttribute("autofocus", "");
      }

      const updateAddButton = () => {
        const v = selectedVariants[index];
        addBtn.replaceChildren();
        if (!v || !v.available || !v.id) {
          addBtn.disabled = true;
          addBtn.setAttribute("aria-label", labels.soldOut);
          addBtn.textContent = labels.soldOut;
        } else {
          addBtn.disabled = false;
          const ariaText = v.price ? `${labels.add} · ${v.price}` : labels.add;
          addBtn.setAttribute("aria-label", ariaText);
          addBtn.appendChild(el("span", "slb-btn-label", labels.add));
          if (v.price) {
            const sep = el("span", "", " · ");
            sep.setAttribute("aria-hidden", "true");
            addBtn.appendChild(sep);
            addBtn.appendChild(el("span", "slb-btn-price", v.price));
          }
        }
        renderPriceContent(priceTargetEl, v);
        syncItemUI(index);
      };

      if (variants.length > 1 && variants.length <= 5) {
        const swatchGroup = el("div", "slb-swatches");
        swatchGroup.setAttribute("role", "group");
        swatchGroup.setAttribute("aria-label", labels.option);
        const swatchButtons = [];

        variants.forEach((variant) => {
          const btn = el("button", "slb-swatch-btn");
          btn.type = "button";
          const isSelected = String(variant.id) === String(selectedVariants[index].id);
          btn.setAttribute("aria-pressed", isSelected ? "true" : "false");
          if (!variant.available) {
            btn.dataset.unavailable = "true";
            btn.setAttribute("aria-label", `${variant.title || ""} (${labels.soldOut})`);
          }
          const dot = el("span", "slb-swatch-dot");
          dot.setAttribute("aria-hidden", "true");
          dot.style.background = inferSwatchColor(variant);
          btn.appendChild(dot);
          btn.appendChild(el("span", "slb-swatch-label", variant.title || ""));
          btn.addEventListener("click", () => {
            selectedVariants[index] = variant;
            swatchButtons.forEach((sb, idx) => {
              sb.setAttribute(
                "aria-pressed",
                String(variants[idx].id) === String(selectedVariants[index].id) ? "true" : "false",
              );
            });
            updateAddButton();
          });
          swatchGroup.appendChild(btn);
          swatchButtons.push(btn);
        });
        controls.appendChild(swatchGroup);
      } else if (variants.length > 5) {
        const select = el("select", "slb-variant-select");
        select.setAttribute("aria-label", labels.option);
        variants.forEach((variant) => {
          const optText = variant.available ? variant.title : `${variant.title} (${labels.soldOut})`;
          const opt = el("option", "", optText);
          opt.value = String(variant.id);
          if (String(variant.id) === String(selectedVariants[index].id)) opt.selected = true;
          select.appendChild(opt);
        });
        select.addEventListener("change", () => {
          const matched = variants.find((v) => String(v.id) === select.value);
          if (matched) {
            selectedVariants[index] = matched;
            updateAddButton();
          }
        });
        controls.appendChild(select);
      }

      updateAddButton();

      addBtn.addEventListener("click", async () => {
        const current = selectedVariants[index];
        if (!current || !current.id || !current.available || addBtn.disabled) return;
        addBtn.disabled = true;
        addBtn.textContent = labels.adding;

        try {
          if (isDemoCart) {
            await new Promise((resolve) => window.setTimeout(resolve, 260));
          } else {
            const res = await window.fetch("/cart/add.js", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                items: [{ id: Number(current.id), quantity: 1 }],
              }),
            });
            if (!res.ok) throw new Error("Cart error");
          }
          addBtn.dataset.state = "added";
          addBtn.textContent = `✓ ${labels.added}`;
          root.dispatchEvent(
            new CustomEvent("storisoft:cart-added", {
              bubbles: true,
              detail: { variantId: current.id, title: item.title },
            }),
          );
          window.setTimeout(() => {
            delete addBtn.dataset.state;
            updateAddButton();
          }, 1600);
        } catch {
          addBtn.textContent = labels.error;
          window.setTimeout(() => {
            updateAddButton();
          }, 1600);
        }
      });

      const actions = el("div", "slb-card-actions");
      actions.appendChild(addBtn);

      if (item.url) {
        const viewLink = el("a", "slb-btn-secondary", labels.view);
        viewLink.href = item.url;
        actions.appendChild(viewLink);
      }

      controls.appendChild(actions);
      return controls;
    }

    function renderRailDetails(index) {
      stripItems.forEach((entry, idx) => {
        const showDetail = isExpanded && useSplitRailWhenExpanded && index === idx;
        if (entry.detail) {
          entry.detail.remove();
          entry.detail = null;
        }
        if (showDetail) {
          const detail = el("div", "slb-strip-detail");
          detail.appendChild(buildPurchaseControls(idx, entry.priceEl));
          entry.card.appendChild(detail);
          entry.detail = detail;
        }
      });
    }

    function setActiveVisual(index) {
      if (index !== null) lastActiveIndex = index;
      activeIndex = index;
      if (index === null) clearStaleHash();
      pinButtons.forEach((btn, idx) => {
        const active = index === idx;
        btn.setAttribute("aria-expanded", active ? "true" : "false");
        btn.dataset.active = active ? "true" : "false";
      });
      stripItems.forEach((entry, idx) => {
        entry.card.dataset.active = index === idx ? "true" : "false";
        entry.rowBtn.setAttribute("aria-expanded", index === idx ? "true" : "false");
      });
      if (stage) {
        if (index !== null && pinButtons[index]) {
          const x = isExpanded ? pinButtons[index].dataset.desktopX : pinButtons[index].dataset.mobileX;
          const y = isExpanded ? pinButtons[index].dataset.desktopY : pinButtons[index].dataset.mobileY;
          stage.style.setProperty("--spot-x", `${x || 50}%`);
          stage.style.setProperty("--spot-y", `${y || 50}%`);
          stage.dataset.spotlight = "true";
        } else {
          stage.dataset.spotlight = "false";
        }
      }
      renderRailDetails(index);
    }

    function applyPinCoordinates(expanded) {
      pinButtons.forEach((btn) => {
        const x = expanded ? btn.dataset.desktopX : btn.dataset.mobileX;
        const y = expanded ? btn.dataset.desktopY : btn.dataset.mobileY;
        if (x) btn.style.setProperty("--slb-x", `${x}%`);
        if (y) btn.style.setProperty("--slb-y", `${y}%`);
      });
    }

    function buildProductCard(index, onClose, titleId) {
      const item = items[index];
      const v = selectedVariants[index];
      const frag = document.createDocumentFragment();
      const head = el("div", "slb-card-head");

      if (item.image) {
        const img = el("img", "slb-card-thumb");
        img.src = item.image;
        img.alt = item.title || "";
        img.loading = "lazy";
        head.appendChild(img);
      }

      const info = el("div", "slb-card-info");
      const headingTag = titleId ? "h2" : "p";
      const titleEl = el(headingTag, "slb-card-title", item.title || "");
      if (titleId) titleEl.id = titleId;
      const priceEl = el("p", "slb-card-price");
      renderPriceContent(priceEl, v);
      info.appendChild(titleEl);
      info.appendChild(priceEl);
      head.appendChild(info);

      const closeBtn = el("button", "slb-close-btn", "×");
      closeBtn.type = "button";
      closeBtn.setAttribute("aria-label", labels.close);
      closeBtn.addEventListener("click", onClose);
      head.appendChild(closeBtn);
      frag.appendChild(head);
      frag.appendChild(buildPurchaseControls(index, priceEl, Boolean(titleId)));
      return frag;
    }

    function positionPopover(pinBtn) {
      if (!popover || !stage) return;
      const stageRect = stage.getBoundingClientRect();
      const pinRect = pinBtn.getBoundingClientRect();
      const popWidth = Math.min(276, Math.max(216, Math.floor(stageRect.width * 0.54) - 12));
      popover.style.width = `${popWidth}px`;

      const pinCenterX = pinRect.left - stageRect.left + pinRect.width / 2;
      const pinCenterY = pinRect.top - stageRect.top + pinRect.height / 2;
      const margin = 12;
      const gap = 16;
      const estHeight = popover.offsetHeight || 180;

      const clampX = (x) => Math.max(margin, Math.min(x, stageRect.width - popWidth - margin));
      const clampY = (y) => Math.max(margin, Math.min(y, stageRect.height - estHeight - margin));

      const otherPins = pinButtons
        .filter((b) => b !== pinBtn)
        .map((b) => {
          const r = b.getBoundingClientRect();
          const cx = r.left - stageRect.left + r.width / 2;
          const cy = r.top - stageRect.top + r.height / 2;
          return { x1: cx - 24, y1: cy - 24, x2: cx + 24, y2: cy + 24 };
        });

      const candidates = [
        { left: clampX(pinCenterX + gap), top: clampY(pinCenterY - estHeight - 10), pref: 0 },
        { left: clampX(pinCenterX + gap), top: clampY(pinCenterY - estHeight / 2), pref: 1 },
        { left: clampX(pinCenterX - popWidth - gap), top: clampY(pinCenterY - estHeight - 10), pref: 2 },
        { left: clampX(pinCenterX - popWidth - gap), top: clampY(pinCenterY - estHeight / 2), pref: 3 },
        { left: clampX(pinCenterX - popWidth / 2), top: clampY(pinCenterY - estHeight - gap), pref: 4 },
        { left: clampX(pinCenterX + gap), top: clampY(pinCenterY + gap), pref: 5 },
      ];

      let best = candidates[0];
      let bestScore = Infinity;
      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        const cx2 = c.left + popWidth;
        const cy2 = c.top + estHeight;
        let overlap = 0;
        for (let j = 0; j < otherPins.length; j++) {
          const op = otherPins[j];
          const ix = Math.max(0, Math.min(cx2, op.x2) - Math.max(c.left, op.x1));
          const iy = Math.max(0, Math.min(cy2, op.y2) - Math.max(c.top, op.y1));
          overlap += ix * iy;
        }
        const selfOverlap =
          Math.max(0, Math.min(cx2, pinCenterX + 22) - Math.max(c.left, pinCenterX - 22)) *
          Math.max(0, Math.min(cy2, pinCenterY + 22) - Math.max(c.top, pinCenterY - 22));
        const score = (overlap + selfOverlap * 1.5) * 100 + c.pref;
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }

      popover.style.left = `${Math.round(best.left)}px`;
      popover.style.top = `${Math.round(best.top)}px`;
    }

    function closePopover() {
      if (!popover) return;
      popover.dataset.open = "false";
      popover.hidden = true;
    }

    function openItem(index, options = { focusSheet: true }) {
      const item = items[index];
      const pinBtn = pinButtons[index];
      if (!item || !pinBtn) return;

      clearStaleHash();
      setActiveVisual(index);

      if (isExpanded) {
        if (sheet && sheet.open) closeSheetAnimated(sheet);
        if (useSplitRailWhenExpanded) {
          closePopover();
          return;
        }
        if (popover) {
          popover.replaceChildren(
            buildProductCard(index, () => {
              closePopover();
              setActiveVisual(null);
            }),
          );
          popover.hidden = false;
          positionPopover(pinBtn);
          window.requestAnimationFrame(() => {
            popover.dataset.open = "true";
          });
        }
      } else {
        closePopover();
        if (sheet && sheetBody) {
          const titleId = `slb-sheet-title-${root.dataset.slbId || "block"}`;
          sheetBody.replaceChildren(
            buildProductCard(
              index,
              () => {
                closeSheetAnimated(sheet);
              },
              titleId,
            ),
          );
          if (!sheet.open && options.focusSheet) {
            sheet.removeAttribute("data-closing");
            sheet.showModal();
          }
        }
      }
    }

    function handleViewportChange(width) {
      const nextExpanded = width >= EXPANDED_BREAKPOINT;
      const changed = nextExpanded !== isExpanded || !root.dataset.slbReady;
      isExpanded = nextExpanded;
      root.dataset.slbViewport = isExpanded ? "expanded" : "compact";
      root.dataset.slbReady = "true";
      applyPinCoordinates(isExpanded);

      if (changed) {
        renderRailDetails(activeIndex);
      }

      if (changed && activeIndex !== null) {
        if (isExpanded) {
          if (sheet && sheet.open) closeSheetAnimated(sheet);
          openItem(activeIndex, { focusSheet: false });
        } else {
          closePopover();
        }
      } else if (isExpanded && !useSplitRailWhenExpanded && activeIndex !== null && popover && !popover.hidden) {
        positionPopover(pinButtons[activeIndex]);
      }
    }

    if (strip) {
      items.forEach((item, index) => {
        const card = el("div", "slb-strip-item");
        card.dataset.active = "false";

        const rowBtn = el("button", "slb-strip-row");
        rowBtn.type = "button";
        rowBtn.setAttribute("aria-expanded", "false");

        rowBtn.appendChild(el("span", "slb-strip-index", index + 1));

        if (item.image) {
          const img = el("img", "slb-strip-thumb");
          img.src = item.image;
          img.alt = "";
          img.loading = "lazy";
          rowBtn.appendChild(img);
        }

        const meta = el("span", "slb-strip-meta");
        meta.appendChild(el("span", "slb-strip-title", item.title || ""));
        const priceEl = el("span", "slb-strip-price");
        renderPriceContent(priceEl, selectedVariants[index]);
        meta.appendChild(priceEl);
        rowBtn.appendChild(meta);

        rowBtn.addEventListener("mouseenter", () => {
          if (isExpanded && activeIndex === null) {
            pinButtons[index].dataset.active = "true";
          }
        });
        rowBtn.addEventListener("mouseleave", () => {
          if (isExpanded && activeIndex === null) {
            pinButtons[index].dataset.active = "false";
          }
        });
        rowBtn.addEventListener("click", () => {
          if (isExpanded && useSplitRailWhenExpanded && activeIndex === index) {
            setActiveVisual(null);
            return;
          }
          openItem(index);
        });

        card.appendChild(rowBtn);
        strip.appendChild(card);
        stripItems.push({ card, rowBtn, priceEl, detail: null });
      });
    }

    pinButtons.forEach((btn, index) => {
      btn.addEventListener("click", () => {
        if (
          activeIndex === index &&
          ((isExpanded && (useSplitRailWhenExpanded || (popover && !popover.hidden))) ||
            (sheet && sheet.open))
        ) {
          closePopover();
          if (sheet && sheet.open) closeSheetAnimated(sheet);
          setActiveVisual(null);
          return;
        }
        openItem(index);
      });

      btn.addEventListener("keydown", (event) => {
        if (event.key === "ArrowRight") {
          event.preventDefault();
          const next = (index + 1) % pinButtons.length;
          pinButtons[next].focus();
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          const prev = (index - 1 + pinButtons.length) % pinButtons.length;
          pinButtons[prev].focus();
        } else if (event.key === "Escape" && isExpanded) {
          closePopover();
          setActiveVisual(null);
        }
      });
    });

    if (sheet) {
      bindClosedByFallback(sheet);
      sheet.addEventListener("cancel", (event) => {
        event.preventDefault();
        closeSheetAnimated(sheet);
      });
      sheet.addEventListener("close", () => {
        if (!isExpanded) setActiveVisual(null);
      });

      if (dragHandle) {
        let startY = null;
        let currentDelta = 0;

        dragHandle.addEventListener("pointerdown", (event) => {
          startY = event.clientY;
          currentDelta = 0;
          dragHandle.setPointerCapture(event.pointerId);
        });
        dragHandle.addEventListener("pointermove", (event) => {
          if (startY === null) return;
          currentDelta = Math.max(0, event.clientY - startY);
          sheet.style.transform = `translateY(${currentDelta}px)`;
        });
        dragHandle.addEventListener("pointerup", (event) => {
          if (startY === null) return;
          if (dragHandle.hasPointerCapture(event.pointerId)) {
            dragHandle.releasePointerCapture(event.pointerId);
          }
          startY = null;
          sheet.style.transform = "";
          if (currentDelta > 72) {
            closeSheetAnimated(sheet);
          }
        });
      }
    }

    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      const returnIdx = activeIndex !== null ? activeIndex : lastActiveIndex;
      if (sheet && sheet.open) {
        closeSheetAnimated(sheet);
        setActiveVisual(null);
        if (returnIdx !== null && pinButtons[returnIdx]) pinButtons[returnIdx].focus();
      } else if (isExpanded && popover && !popover.hidden) {
        closePopover();
        setActiveVisual(null);
        if (returnIdx !== null && pinButtons[returnIdx]) pinButtons[returnIdx].focus();
      } else if (isExpanded && activeIndex !== null) {
        setActiveVisual(null);
      }
    });

    document.addEventListener("click", (event) => {
      if (!isExpanded || !popover || popover.hidden) return;
      if (!root.contains(event.target)) {
        closePopover();
        setActiveVisual(null);
      }
    });

    handleViewportChange(root.getBoundingClientRect().width || window.innerWidth);

    if (typeof window.ResizeObserver === "function") {
      let roRaf = 0;
      const ro = new window.ResizeObserver((entries) => {
        const width = entries[entries.length - 1].contentRect.width;
        if (roRaf) window.cancelAnimationFrame(roRaf);
        roRaf = window.requestAnimationFrame(() => {
          roRaf = 0;
          handleViewportChange(width);
        });
      });
      ro.observe(root);
    } else {
      window.addEventListener("resize", () => {
        handleViewportChange(root.getBoundingClientRect().width || window.innerWidth);
      });
    }

    if (root.dataset.initialPin !== undefined) {
      const initialIdx = Number.parseInt(root.dataset.initialPin, 10);
      if (Number.isInteger(initialIdx) && initialIdx >= 0 && initialIdx < items.length) {
        window.requestAnimationFrame(() => openItem(initialIdx));
      }
    }
  }

  function initAll() {
    document.querySelectorAll(".slb-root").forEach(initBlock);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    initAll();
  }

  document.addEventListener("shopify:section:load", (event) => {
    const scope = event.target instanceof Element ? event.target : document;
    scope.querySelectorAll(".slb-root").forEach((node) => {
      delete node.dataset.slbInit;
      initBlock(node);
    });
  });
})();
