// ==UserScript==
// @name         Property Meld – Auto HST Line Item (13%)
// @namespace    http://tampermonkey.net/
// @version      10.1
// @description  Adds a button on Property Meld expenditure pages to automatically add or update an HST (13%) line item. Auto-detects page loads without needing a refresh.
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

    const EXPENDITURE_URL = /\/(meld\/[^/]+\/expenditures|melds\/expenditures\/[^/]+)/;
    const isExpenditurePage = () => EXPENDITURE_URL.test(location.href);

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
    const getAllRows = () => Array.from(document.querySelectorAll('.invoice-line-items-row'));

    const getDesc = row =>
        (row.querySelector('textarea[data-testid="expenditure-description-input"]')?.value || '').trim();

    const isHSTRow = row => getDesc(row).toUpperCase() === HST_DESCRIPTION;

    const isBlankRow = row => {
        const price = parseFloat(
            (row.querySelector('input.line-item-price-input')?.value || '0').replace(/[^0-9.-]/g, '')
        ) || 0;
        return getDesc(row) === '' && price === 0;
    };

    function parseDollar(str) {
        const val = parseFloat((str || '').replace(/[^0-9.-]/g, ''));
        return isNaN(val) ? 0 : val;
    }

    function calcSubtotal() {
        const rows = getAllRows();
        let subtotal = 0;
        rows.forEach(row => {
            if (isHSTRow(row)) return;
            const totalDiv = row.querySelector('.line-item-total');
            subtotal += parseDollar(totalDiv ? totalDiv.textContent : '0');
        });
        return Math.round(subtotal * 100) / 100;
    }

    // ─── Fill a row with HST values ───────────────────────────────────────────────
    async function fillRow(row, hstAmount) {
        const descTA = row.querySelector('textarea[data-testid="expenditure-description-input"]');
        if (descTA) { descTA.focus(); reactSet(descTA, HST_DESCRIPTION); }
        await sleep(150);

        const typeSelect = row.querySelector('select[data-testid="expenditure-type-input"]');
        if (typeSelect) reactSet(typeSelect, HST_TYPE_VALUE);
        await sleep(150);

        const qtyInput = row.querySelector('input[data-testid="expenditure-quantity-input"]');
        if (qtyInput) reactSet(qtyInput, '1');
        await sleep(150);

        const priceInput = row.querySelector('input.line-item-price-input');
        if (priceInput) {
            priceInput.focus();
            reactSet(priceInput, hstAmount.toFixed(2));
            priceInput.blur();
        }
        await sleep(150);
    }

    // ─── Main HST handler ─────────────────────────────────────────────────────────
    async function handleHST() {
        const subtotal = calcSubtotal();
        if (subtotal === 0) {
            toast('⚠️ No totals found — enter your line items first.', true);
            return;
        }

        const hstAmount = Math.round(subtotal * HST_RATE * 100) / 100;
        const rows      = getAllRows();

        const existing = rows.find(isHSTRow);
        if (existing) {
            await fillRow(existing, hstAmount);
            toast(`✅ HST updated: $${hstAmount.toFixed(2)}  (13% of $${subtotal.toFixed(2)})`);
            return;
        }

        const blank = rows.find(isBlankRow);
        if (blank) {
            await fillRow(blank, hstAmount);
            toast(`✅ HST added: $${hstAmount.toFixed(2)}  (13% of $${subtotal.toFixed(2)})`);
            return;
        }

        const addBtn = Array.from(document.querySelectorAll('.line-item-add'))
            .find(el => el.textContent.includes('Add line item'));
        if (!addBtn) { toast('⚠️ Could not find "Add line item" button.', true); return; }

        addBtn.click();

        let newRow = null;
        for (let i = 0; i < 20; i++) {
            await sleep(150);
            const updated = getAllRows();
            if (updated.length > rows.length) { newRow = updated[updated.length - 1]; break; }
        }

        if (!newRow) { toast('⚠️ New row did not appear — please try again.', true); return; }

        await fillRow(newRow, hstAmount);
        toast(`✅ HST added: $${hstAmount.toFixed(2)}  (13% of $${subtotal.toFixed(2)})`);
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

    function removeButton() {
        const btn = document.getElementById('pm-hst-btn');
        if (btn) { btn.remove(); console.log('[HST Script] Button removed.'); }
    }

    // ─── Invoice DOM check ────────────────────────────────────────────────────────
    const invoiceSelector = '.invoice-line-items-row, .invoice-table, .line-item-add';
    const invoiceReady = () => !!document.querySelector(invoiceSelector);

    // ─── checkState: the single source of truth for button visibility ─────────────
    function checkState() {
        if (isExpenditurePage() && invoiceReady()) {
            injectButton();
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
            checkState();
        }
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
