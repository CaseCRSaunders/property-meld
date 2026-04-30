# Property Meld – Auto HST Line Item (13%)

A Tampermonkey userscript that automatically adds or updates an HST (13%) line item on Property Meld expenditure pages.

## What It Does

- Adds a **🧾 Add / Update HST (13%)** button to every Property Meld expenditure page
- Calculates 13% HST based on the sum of all non-HST line items
- If an HST line item already exists, it **updates** it to reflect the current total
- If no HST line item exists, it **adds** one automatically using a blank row or by clicking "Add line item"
- Auto-detects navigation between expenditure pages without needing a page refresh

---

## Installation

### Step 1 — Install Tampermonkey

Install the Tampermonkey extension for your browser:

- [Chrome](https://chrome.google.com/webstore/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo)
- [Opera](https://addons.opera.com/en/extensions/details/tampermonkey-beta/)

### Step 2 — Configure Tampermonkey Site Access

This is required for the script to inject automatically without prompting a reload each time.

**Chrome:**
1. Go to `chrome://extensions/`
2. Find **Tampermonkey** → click **Details**
3. Under **Site Access** → click **On specific sites** or **On all sites**
4. Add `https://app.propertymeld.com/*`

**Opera:**
1. Go to `opera://extensions/`
2. Find **Tampermonkey** → click **Details**
3. Under **Site Access** → add `https://app.propertymeld.com/*`

### Step 3 — Install the Script

Click the link below to install directly via Tampermonkey:

[**➕ Install Script**](https://raw.githubusercontent.com/YOUR-USERNAME/YOUR-REPO-NAME/main/propertymeld_hst.user.js)

> Tampermonkey will open and show you the script — click **Install** to confirm.

---

## Usage

1. Navigate to any expenditure page in Property Meld
2. Enter your line items as normal
3. When ready, click the **🧾 Add / Update HST (13%)** button in the bottom-right corner
4. The HST line item will be added or updated automatically
5. Click **Save** as normal to save the expenditure

### Notes
- The button only appears on expenditure pages
- HST is calculated on the **Item Total** of each line item (Price × Quantity)
- Clicking the button a second time after adding more line items will **update** the HST correctly without compounding
- The HST line item is set to: Description = `HST`, Type = `Other`, Quantity = `1`

---

## Adjusting the Tax Rate

If you need to change the tax rate, open the script in Tampermonkey and edit the `HST_RATE` constant at the top:

```js
const HST_RATE = 0.13; // 13% HST — change this if needed
```

---

## Troubleshooting

**Button doesn't appear on the expenditure page**
- Make sure you've completed Step 2 (site access configuration)
- Check that the script is enabled in the Tampermonkey dashboard

**HST amount is incorrect**
- Make sure all line item prices are entered before clicking the button
- The script reads the rendered **Total** column per row, so ensure quantities are set correctly first

**Script stopped working after a Property Meld update**
- Property Meld may have changed their HTML structure — open a GitHub issue and we'll update the selectors

---

## Contributing

Pull requests welcome. If Property Meld updates their UI and breaks the script, please open an issue with the new HTML structure if possible.
