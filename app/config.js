// Sirocco Amplify on X Layer: chain, contracts and markets.
export const CHAIN_ID = 196;
export const EXPLORER = 'https://www.oklink.com/xlayer';
export const RPCS = ['https://rpc.xlayer.tech', 'https://xlayerrpc.okx.com'];

export const ADDR = {
  morpho: '0xeb00C490E888286357dC5B0a35D37D9260D11Ab5',
  usdc: '0xB6CEceAB302E2E4948951eE7843FC24E92933061',
  quoter: '0x976183AC3d09840D243A88c0268BADb3B3e3259f',
  router: '0x4f0C28f5926AFDA16bf2506D5D9e57Ea190f9bcA', // Uniswap v3 SwapRouter02, for 1x
  multicall3: '0xcA11bde05977b3631167028862bE2a173976CA11',
};

// The order is the contracts' market index.
export const MARKETS = [
  {
    id: 'spyx', img: 'assets/tokens/spyx.png', index: 0, ticker: 'SPYx', name: 'S&P 500', short: 'S&P', risk: 1, text: 'S&P', bg: '#1f3b73',
    token: '0xE7E553Cd128F0011777323A0b44a7b96EA1CB540', feed: '0xFf1Ad069D1500970e5f0e5375b011C24EA819950',
    morphoId: '0xdfd1a7454eb7ae5dbbd4399f35e0207255ab479b3ceaf42cd6ec5cf2cbb8ddcc', lltv: 0.86, maxLev: 3,
    buyPath: ['USDC', 100, 'USDG', 500, 'SPYx'],
    about: 'SPYx is a tokenized share of the SPDR S&P 500 ETF, the 500 largest US companies. It is the calmest market on Sirocco, so Morpho lends more against it: Amplify goes up to 3x.',
  },
  {
    id: 'qqqx', img: 'assets/tokens/qqqx.png', index: 1, ticker: 'QQQx', name: 'Nasdaq 100', short: 'QQQ', risk: 2, text: 'QQQ', bg: '#0b6e4f',
    token: '0x4C1AE29c159838fC1b224636E28E086EB69101f7', feed: '0x70149e006a03dF3739B8C37E4d80145Dea4c09F6',
    morphoId: '0x0c852bb690ec939c27ca6771de584d47e97b47a4a988526a739821fc529da9c2', lltv: 0.86, maxLev: 3,
    buyPath: ['USDC', 500, 'QQQx'],
    about: 'QQQx is a tokenized share of the Invesco QQQ ETF, the 100 largest Nasdaq companies. Amplify goes up to 3x on it, borrowed from Morpho in your own name.',
  },
  {
    id: 'nvdax', img: 'assets/tokens/nvdax.png', index: 2, ticker: 'NVDAx', name: 'NVIDIA', logo: 'nvidia', risk: 3,
    token: '0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5', feed: '0x761FE3B4C1043862bB0c53F5fAAe19F159F6b303',
    morphoId: '0x0c19a193032b01e2ecee6a0a35e9be9a905a78c52f24a56c6a2f64bd2e0b5601', lltv: 0.77, maxLev: 2,
    buyPath: ['USDC', 100, 'USDG', 500, 'NVDAx'],
    about: 'NVDAx is a tokenized share of NVIDIA Corporation, backed one to one by the underlying stock. With Amplify you hold up to 2 times your NVIDIA exposure from one deposit, or buy it plain at 1x. The leverage is borrowed from Morpho, in your own name, and you can close at any time.',
  },
  {
    id: 'googlx', img: 'assets/tokens/googlx.png', index: 3, ticker: 'GOOGLx', name: 'Alphabet', risk: 2, text: 'G', bg: '#4285f4',
    token: '0xf8c5308F80E459bb53d9EbE689854d9cBb2Caa6f', feed: '0x64B67C4C176E78064E0470a062C83c17AE0FA779',
    morphoId: '0xeb1d5993406983798777f691ad975422e9ada82f85cc13a1c3d6584416933b5d', lltv: 0.77, maxLev: 2,
    buyPath: ['USDC', 100, 'USDG', 500, 'SPYx', 500, 'GOOGLx'],
    about: 'GOOGLx is a tokenized share of Alphabet Inc. Amplify lets you hold up to 2 times your Alphabet exposure from one deposit, borrowed from Morpho in your own name.',
  },
];

export const TOKENS = {
  USDC: '0xB6CEceAB302E2E4948951eE7843FC24E92933061',
  USDG: '0x4ae46a509F6b1D9056937BA4500cb143933D2dc8',
  NVDAx: '0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5',
  SPYx: '0xE7E553Cd128F0011777323A0b44a7b96EA1CB540',
  QQQx: '0x4C1AE29c159838fC1b224636E28E086EB69101f7',
  GOOGLx: '0xf8c5308F80E459bb53d9EbE689854d9cBb2Caa6f',
};

// 1x is a plain buy on Uniswap (no Morpho, no Sirocco contract); 2x and 3x go through Amplify.
// Leverage codes of the contracts: leverage = 1 + code / 2.
export const LEVERAGES = [1, 2, 3];
// Why 3x is off on the 77% LLTV markets: its LTV would be ~87% of the threshold, and the policy
// circuit refuses opens above 81.25% (MAX_OPEN_RATIO 13/16).
export const NO_3X = 'Morpho lends at most 77% against this stock: at 3x the position would start 13% from liquidation, and the policy circuit refuses it';
export const levCode = (lev) => Math.round((lev - 1) * 2);

// Shield triggers (64ths of the LLTV), as in circuits/src/rules.ts: close to liquidation on purpose.
export const SHIELD_TRIGGERS = [58 / 64, 60 / 64, 61 / 64, 62 / 64];
export const SHIELD_DEFAULT = 2; // 95.3%

export const FEE = 0.001; // 0.10% of the size, on open and on close
