# Sirocco app (Amplify page)

Static front prototype of the Sirocco app: the Amplify page with the market column, the hero box, the price chart, the leverage simulator, details, about and positions. All numbers are demo data.

## Run

ES modules need an http server:

```
python3 -m http.server 5190
```

Then open http://localhost:5190. Markets are routed by hash (`#nvdax`, `#tslax`, `#aaplx`, `#amdx`, `#spyx`).

## Files

- `index.html`, `styles.css`, `app.js`: page, styles, data and interactions (market switch, chart, simulator, menu)
- `nav-icons.js`: nav icons that morph into the Sirocco mark on hover
- `detail-icons.js`: icons of the Details rows and the positions empty state
- `stock-logos.js`: stock logos used in the coins
- `assets/`: background, Sirocco marks, nav icons, mark geometry
- `lab/`: design boards used to draw the icons

Wallet connection is not wired yet: Connect Wallet shows a toast.
