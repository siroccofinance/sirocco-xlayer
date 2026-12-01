# Sirocco keeper: beats the market breakers and runs the Shield on X Layer mainnet.
FROM node:22-alpine
WORKDIR /sirocco
COPY app/vendor/viem.js app/vendor/viem.js
COPY scripts/keeper.mjs scripts/keeper.mjs
COPY scripts/vendor scripts/vendor
COPY deployments/xlayer.json deployments/xlayer.json
ENV NODE_ENV=production
# KEEPER_KEY comes from `fly secrets set`
CMD ["node", "scripts/keeper.mjs"]
