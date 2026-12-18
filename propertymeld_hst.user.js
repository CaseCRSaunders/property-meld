// ==UserScript==
// @name         Property Meld – Auto HST Line Item (13%)
// @namespace    http://tampermonkey.net/
// @version      14.3
// @description  Adds a button on Property Meld's bill form (Costs tab) to automatically add or update an HST (13%) line item. Auto-detects the form opening without needing a refresh.
// @author       You
// @match        https://app.propertymeld.com/*
// @run-at       document-start
// @grant        none
// @updateURL    https://raw.githubusercontent.com/CaseCRSaunders/property-meld/main/propertymeld_hst.user.js
// @downloadURL  https://raw.githubusercontent.com/CaseCRSaunders/property-meld/main/propertymeld_hst.user.js
// ==/UserScript==

(function () {
    'use strict';

    const HST_RATE        = 0.13;
    const HST_DESCRIPTION = 'HST';
    const HST_TYPE_VALUE  = 'OTHER';

    const sleep = ms => new Promise(r => setTimeout(r, ms));

    // ─── React-compatible setter ──────────────────────────────────────────────────
    function reactSet(el, value) {
        const proto =
            el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype :
            el.tagName === 'SELECT'   ? window.HTMLSelectElement.prototype   :
                                        window.HTMLInputElement.prototype;
        const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (nativeSetter) nativeSetter.call(el, value);
        else el.value = value;
        el.dispatchEvent(new Event('input',  { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('blur',   { bubbles: true }));
    }

    // ─── Toast ────────────────────────────────────────────────────────────────────
    function toast(msg, isError = false) {
        const t = document.createElement('div');
        t.textContent = msg;
        Object.assign(t.style, {
            position:     'fixed',
            bottom:       '80px',
            right:        '24px',
            zIndex:       '2147483647',
            padding:      '11px 18px',
            background:   isError ? '#dc2626' : '#16a34a',
            color:        '#fff',
            borderRadius: '8px',
            fontSize:     '13px',
            fontWeight:   '600',
            boxShadow:    '0 4px 16px rgba(0,0,0,0.22)',
            maxWidth:     '340px',
            lineHeight:   '1.4',
            opacity:      '1',
            transition:   'opacity 0.5s ease',
        });
        document.body.appendChild(t);
        setTimeout(() => { t.style.opacity = '0'; }, 3400);
        setTimeout(() => t.remove(), 3900);
    }

    // ─── Row helpers ──────────────────────────────────────────────────────────────

    // TrueCost (Dec 2026) split the old expenditure form in two, and the button
    // has to work on BOTH:
    //   * Meld Cost Items — the "Add Cost" table on the Costs tab, where costs
    //     are captured. Test ids are meld-cost-line-item-*, the description is
    //     an <input>, there is no markup column, and saving uses its own
    //     button whose test id ends with the meld id.
    //   * Bill flyout — opened with View Bill / Create Bill. Test ids are
    //     meld-bill-line-item-*, EXCEPT the amount, which is
    //     meld-price-line-item-cost-*. It has a markup column and a plain
    //     "Save" button.
    // Both address line items by ZERO-BASED INDEX; neither has a row container.
    //
    // Counting trap (confirmed live 2026-12-18): every line ALSO renders wrapper
    // divs whose test ids read "...-description-row-0", "...-price-row-0" and so
    // on. A plain prefix match therefore counts each line TWICE — a 3-line bill
    // reported 6 rows. Indexes 3-5 then addressed lines that don't exist, every
    // accessor returned null, and such a phantom looked BLANK (no description,
    // no price), so the HST button filled nothing, never reached the add-a-line
    // step, and still reported success. Match the exact numeric form instead.
    const strictCount = (prefix) =>
        [...document.querySelectorAll(`[data-testid^="${prefix}"]`)]
            .filter(el => new RegExp(`^${prefix}\\d+$`).test(el.getAttribute('data-testid') || ''))
            .length;

    const FORMS = {
        bill: {
            name:    'bill',
            present: () => !!document.querySelector('[data-testid="meld-bill-new-line-item-button"]'),
            desc:    i => document.querySelector(`[data-testid="meld-bill-line-item-description-${i}"]`),
            type:    i => document.querySelector(`[data-testid="meld-bill-line-item-type-${i}"]`),
            cost:    i => document.querySelector(`[data-testid="meld-price-line-item-cost-${i}"]`),
            markup:  i => document.querySelector(`[data-testid="meld-bill-line-item-markup-${i}"]`),
            qty:     i => document.querySelector(`[data-testid="meld-bill-line-item-quantity-${i}"]`),
            count:   () => strictCount('meld-bill-line-item-description-'),
            addBtn:  () => document.querySelector('[data-testid="meld-bill-new-line-item-button"]')
                        || [...document.querySelectorAll('button,a')]
                             .find(e => e.offsetParent && /^new\s+line\s+item$/i.test((e.textContent || '').trim()))
                        || null,
        },
        cost: {
            name:    'cost',
            present: () => !!document.querySelector('[data-testid^="meld-cost-line-item-description-"]'),
            desc:    i => document.querySelector(`[data-testid="meld-cost-line-item-description-${i}"]`),
            type:    i => document.querySelector(`[data-testid="meld-cost-line-item-type-${i}"]`),
            cost:    i => document.querySelector(`[data-testid="meld-cost-line-item-cost-${i}"]`),
            markup:  () => null,   // cost items carry no markup
            qty:     i => document.querySelector(`[data-testid="meld-cost-line-item-quantity-${i}"]`),
            count:   () => strictCount('meld-cost-line-item-description-'),
            // The "Add Cost" button itself carries no test id, so match it by
            // name; the Costs tab's own wrapper is the fallback.
            addBtn:  () => [...document.querySelectorAll('button,a')]
                             .find(e => e.offsetParent && /^add\s+cost$/i.test((e.textContent || '').trim()))
                        || document.querySelector('[data-testid="meld-details-costs-add-line-item"] button, [data-testid="meld-details-costs-add-line-item"] a')
                        || null,
        },
    };

    // The bill flyout sits on top of the Costs tab, so prefer it when both exist.
    const activeForm = () => (FORMS.bill.present() ? FORMS.bill : FORMS.cost.present() ? FORMS.cost : null);
    const isExpenditurePage = () => !!activeForm();

    const DESC_EL   = i => activeForm()?.desc(i);
    const TYPE_EL   = i => activeForm()?.type(i);
    const COST_EL   = i => activeForm()?.cost(i);
    const MARKUP_EL = i => activeForm()?.markup(i);
    const QTY_EL    = i => activeForm()?.qty(i);

    const rowCount  = () => activeForm()?.count() ?? 0;
    const getAllRows = () => Array.from({ length: rowCount() }, (_, i) => i);

    const getDesc = i => (DESC_EL(i)?.value || '').trim();

    const isHSTRow = i => getDesc(i).toUpperCase() === HST_DESCRIPTION;

    // A row only counts as blank if its fields are actually on the page. Without
    // this check an index that addresses nothing reads as empty, and the HST
    // then gets "written" to a line that doesn't exist.
    const isBlankRow = i => {
        if (!DESC_EL(i) || !COST_EL(i)) return false;
        const price = parseFloat((COST_EL(i)?.value || '0').replace(/[^0-9.-]/g, '')) || 0;
        return getDesc(i) === '' && price === 0;
    };

    function parseDollar(str) {
        const val = parseFloat((str || '').replace(/[^0-9.-]/g, ''));
        return isNaN(val) ? 0 : val;
    }

    // The rendered Total column carries no test id, so derive each line's total
    // instead of scraping it. This also stays correct if a markup is applied.
    function rowTotal(i) {
        const cost   = parseDollar(COST_EL(i)?.value);
        const qty    = parseDollar(QTY_EL(i)?.value) || 1;
        const markup = parseDollar(MARKUP_EL(i)?.value) || 0;
        return Math.round(cost * qty * (1 + markup / 100) * 100) / 100;
    }

    function calcSubtotal() {
        let subtotal = 0;
        getAllRows().forEach(i => { if (!isHSTRow(i)) subtotal += rowTotal(i); });
        return Math.round(subtotal * 100) / 100;
    }

    // ─── Fill a row with HST values ───────────────────────────────────────────────
    // Returns false rather than reporting a success that never happened: writing
    // to a row whose fields aren't there is the failure worth shouting about.
    async function fillRow(i, hstAmount) {
        const descTA = DESC_EL(i);
        if (!descTA || !COST_EL(i)) return false;
        descTA.focus();
        reactSet(descTA, HST_DESCRIPTION);
        await sleep(150);

        const typeSelect = TYPE_EL(i);
        if (typeSelect) reactSet(typeSelect, HST_TYPE_VALUE);
        await sleep(150);

        const qtyInput = QTY_EL(i);
        if (qtyInput) reactSet(qtyInput, '1');
        await sleep(150);

        const priceInput = COST_EL(i);
        if (priceInput) {
            priceInput.focus();
            reactSet(priceInput, hstAmount.toFixed(2));
            priceInput.blur();
        }
        await sleep(150);
        return true;
    }

    // ─── Main HST handler ─────────────────────────────────────────────────────────
    async function handleHST() {
        const subtotal = calcSubtotal();
        if (subtotal === 0) {
            toast('⚠️ No totals found — enter your line items first.', true);
            return false;
        }

        const hstAmount = Math.round(subtotal * HST_RATE * 100) / 100;
        const rows      = getAllRows();

        const existing = rows.find(isHSTRow);
        if (existing !== undefined) {
            if (!(await fillRow(existing, hstAmount))) {
                toast('⚠️ Could not write to the HST line — please try again.', true);
                return false;
            }
            toast(`✅ HST updated: $${hstAmount.toFixed(2)}  (13% of $${subtotal.toFixed(2)})`);
            return true;
        }

        const blank = rows.find(isBlankRow);
        if (blank !== undefined) {
            if (!(await fillRow(blank, hstAmount))) {
                toast('⚠️ Could not write to the empty line — please try again.', true);
                return false;
            }
            toast(`✅ HST added: $${hstAmount.toFixed(2)}  (13% of $${subtotal.toFixed(2)})`);
            return true;
        }

        const addBtn = activeForm()?.addBtn();
        if (!addBtn) { toast('⚠️ Could not find the button that adds a line.', true); return false; }

        addBtn.click();

        let newRow = null;
        for (let i = 0; i < 20; i++) {
            await sleep(150);
            const updated = getAllRows();
            if (updated.length > rows.length) { newRow = updated[updated.length - 1]; break; }
        }

        if (newRow === null) { toast('⚠️ New row did not appear — please try again.', true); return false; }

        if (!(await fillRow(newRow, hstAmount))) {
            toast('⚠️ The new line appeared but could not be filled in.', true);
            return false;
        }
        toast(`✅ HST added: $${hstAmount.toFixed(2)}  (13% of $${subtotal.toFixed(2)})`);
        return true;
    }
    // ─── Button inject / remove ───────────────────────────────────────────────────
    function injectButton() {
        if (document.getElementById('pm-hst-btn')) return;
        if (!document.body) {
            console.log('[HST Script] injectButton called but body not ready, skipping.');
            return;
        }
        const btn = document.createElement('button');
        btn.id = 'pm-hst-btn';
        btn.textContent = '🧾 Add / Update HST (13%)';
        Object.assign(btn.style, {
            position:      'fixed',
            bottom:        '24px',
            right:         '24px',
            zIndex:        '2147483647',
            padding:       '13px 22px',
            background:    '#1a56db',
            color:         '#fff',
            border:        'none',
            borderRadius:  '8px',
            fontSize:      '14px',
            fontWeight:    '700',
            cursor:        'pointer',
            boxShadow:     '0 4px 18px rgba(0,0,0,0.28)',
            letterSpacing: '0.01em',
            transition:    'background 0.15s, transform 0.1s',
        });
        btn.addEventListener('mouseenter', () => btn.style.background = '#1648c4');
        btn.addEventListener('mouseleave', () => btn.style.background = '#1a56db');
        btn.addEventListener('mousedown',  () => btn.style.transform  = 'scale(0.97)');
        btn.addEventListener('mouseup',    () => btn.style.transform  = 'scale(1)');
        btn.addEventListener('click', handleHST);
        document.body.appendChild(btn);
        console.log('[HST Script] Button injected.');
    }

    // ─── Save button intercept ────────────────────────────────────────────────────
    // Watches for the Save button to appear, then intercepts clicks.
    // If there are priced line items but no HST row, shows a warning dialog
    // giving the user the option to add HST first or save anyway.
    // listenerAdded guards addEventListener (once per page, never reset).
    // interceptEnabled is the on/off switch: the form being open, and the
    // temporary bypass when someone chooses "Save Anyway".
    let listenerAdded = false;
    let interceptEnabled = false;

    function removeButton() {
        const btn = document.getElementById('pm-hst-btn');
        if (btn) { btn.remove(); console.log('[HST Script] Button removed.'); }
        interceptEnabled = false; // no form on screen, so nothing to warn about
    }

    function hasNonHSTPricedRows() {
        return getAllRows().some(i => !isHSTRow(i) && rowTotal(i) > 0);
    }

    function hasHSTRow() {
        return getAllRows().some(isHSTRow);
    }

    function showHSTWarning(onAddHST, onSaveAnyway) {
        // Backdrop
        const backdrop = document.createElement('div');
        Object.assign(backdrop.style, {
            position:   'fixed',
            inset:      '0',
            background: 'rgba(0,0,0,0.45)',
            zIndex:     '2147483646',
        });

        // Dialog box
        const dialog = document.createElement('div');
        Object.assign(dialog.style, {
            position:     'fixed',
            top:          '50%',
            left:         '50%',
            transform:    'translate(-50%, -50%)',
            zIndex:       '2147483647',
            background:   '#fff',
            borderRadius: '10px',
            boxShadow:    '0 8px 32px rgba(0,0,0,0.22)',
            padding:      '28px 32px 24px',
            minWidth:     '320px',
            maxWidth:     '420px',
            fontFamily:   'system-ui, sans-serif',
        });

        dialog.innerHTML = `
            <div style="font-size:20px; margin-bottom:10px;">⚠️ HST Not Added</div>
            <div style="font-size:14px; color:#444; margin-bottom:22px; line-height:1.5;">
                This expenditure has line items but no HST has been added yet.<br><br>
                Would you like to add HST (13%) before saving?
            </div>
            <div style="display:flex; gap:10px; justify-content:flex-end;">
                <button id="pm-warn-save" style="
                    padding: 9px 18px; border-radius: 6px; border: 1px solid #ccc;
                    background: #f5f5f5; cursor: pointer; font-size: 13px; font-weight: 600; color: #333;
                ">Save Anyway</button>
                <button id="pm-warn-hst" style="
                    padding: 9px 18px; border-radius: 6px; border: none;
                    background: #1a56db; color: #fff; cursor: pointer; font-size: 13px; font-weight: 700;
                ">Add HST First</button>
            </div>
        `;

        document.body.appendChild(backdrop);
        document.body.appendChild(dialog);

        const cleanup = () => { backdrop.remove(); dialog.remove(); };

        dialog.querySelector('#pm-warn-hst').addEventListener('click', () => {
            cleanup();
            onAddHST();
        });
        dialog.querySelector('#pm-warn-save').addEventListener('click', () => {
            cleanup();
            onSaveAnyway();
        });
        backdrop.addEventListener('click', () => cleanup()); // dismiss on backdrop click
    }

    function attachSaveIntercept() {
        if (listenerAdded) return;

        // React attaches its listeners at the document root during app init,
        // so intercepting on the button itself (even in capture) fires too late.
        // We intercept on document in capture phase — this runs before React sees
        // the event at all, giving us a chance to cancel it.
        document.addEventListener('click', (e) => {
            // Only act if the click target is (or is inside) the save button
            // The Save button carries no test id on the bill flyout, so match it
            // by name — and only "Save", never the status button, which reads
            // "Finalize and Sync" (approves AND syncs) or "Mark billed".
            const clicked = e.target.closest('button');
            // Cost Items has its own save button (test id ends with the meld
            // id); the bill flyout's Save carries no test id at all. Never
            // match the status button: on a draft it reads "Finalize and
            // Sync", which approves AND pushes to the accounting system.
            const saveBtn = clicked && (
                (clicked.getAttribute('data-testid') || '').startsWith('manual-costs-save-button') ||
                /^save(\s+all\s+changes)?$/i.test((clicked.textContent || '').trim())
            ) ? clicked : null;
            if (!saveBtn) return;

            // Only warn if on expenditure page, priced rows exist, and no HST row
            if (!isExpenditurePage()) return;
            if (!hasNonHSTPricedRows() || hasHSTRow()) return;
            if (!interceptEnabled) return; // no form open, or bypassing

            e.stopImmediatePropagation();
            e.preventDefault();
            console.log('[HST Script] Save intercepted — showing HST warning.');

            showHSTWarning(
                // "Add HST First" — run HST handler then re-trigger save
                // Only go on to save once the HST actually landed. Saving after
                // a failed add is the exact outcome this warning exists to stop.
                async () => {
                    if (!(await handleHST())) return;
                    await sleep(500);
                    saveBtn.click();
                },
                // "Save Anyway" — bypass by temporarily disabling intercept
                () => {
                    interceptEnabled = false;
                    saveBtn.click();
                    setTimeout(() => { interceptEnabled = true; }, 100);
                }
            );
        }, true); // true = capture phase, fires before React's handlers

        listenerAdded = true;
        console.log('[HST Script] Save intercept attached at document level.');
    }

    // ─── Invoice DOM check ────────────────────────────────────────────────────────
    const invoiceSelector = '[data-testid="meld-bill-new-line-item-button"], [data-testid^="meld-bill-line-item-description-"], [data-testid^="meld-cost-line-item-description-"]';
    const invoiceReady = () => !!document.querySelector(invoiceSelector);

    // ─── checkState: the single source of truth for button visibility ─────────────
    function checkState() {
        if (isExpenditurePage() && invoiceReady()) {
            injectButton();
            interceptEnabled = true;   // a form is open: warn before saving
        } else if (!isExpenditurePage()) {
            removeButton();
        }
    }

    // ─── Strategy 1: URL polling ──────────────────────────────────────────────────
    let lastUrl = location.href;
    setInterval(() => {
        const currentUrl = location.href;
        if (currentUrl !== lastUrl) {
            console.log('[HST Script] URL changed →', currentUrl);
            lastUrl = currentUrl;
        }
        // Always re-evaluate. The cost editor opens inline with no URL change,
        // so reacting only to navigation left the button missing until the
        // page was refreshed by hand.
        checkState();
    }, 300);

    // ─── Strategy 2: MutationObserver on document.documentElement ────────────────
    // We observe documentElement (not body) so we catch body being created and
    // all subsequent DOM mutations — this works even before body exists.
    const observer = new MutationObserver(() => {
        if (isExpenditurePage() && invoiceReady() && !document.getElementById('pm-hst-btn')) {
            console.log('[HST Script] Invoice DOM detected by MutationObserver.');
            injectButton();
        }
    });

    // ─── Boot: runs at document-start ────────────────────────────────────────────
    // At document-start, documentElement exists but body may not.
    // We observe documentElement so we don't miss anything.
    function boot() {
        console.log('[HST Script] Booting. readyState:', document.readyState, '| URL:', location.href);
        console.log('[HST Script] body exists:', !!document.body);
        console.log('[HST Script] isExpenditurePage:', isExpenditurePage());

        // Attach save intercept IMMEDIATELY at document-start — before React
        // registers any of its own event listeners. This ensures our capture
        // handler is first in the queue when the Save button is clicked.
        attachSaveIntercept();

        // Start observing the root element — safe even before body exists
        try {
            observer.observe(document.documentElement, { childList: true, subtree: true });
            console.log('[HST Script] MutationObserver started on documentElement.');
        } catch(e) {
            console.error('[HST Script] MutationObserver failed:', e);
        }

        // Check immediately in case everything is already ready
        checkState();
    }

    // documentElement always exists when Tampermonkey runs at document-start
    boot();

})();
