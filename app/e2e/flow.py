# End-to-end flow on a local fork of X Layer mainnet (see README): connect, open 2x, Shield, close.
# The injected wallet forwards to anvil, which signs for its default account.

import asyncio, sys
from playwright.async_api import async_playwright
SHIM = """
(() => {
  const RPC = 'http://127.0.0.1:8547', ACC = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
  let id = 0; const ls = {};
  async function rpc(method, params) {
    const r = await fetch(RPC, {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({jsonrpc:'2.0', id: ++id, method, params: params || []})});
    const j = await r.json(); if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; e.data = j.error.data; throw e; } return j.result;
  }
  window.ethereum = {
    isMetaMask: true,
    on: (e, f) => { (ls[e] ||= []).push(f); },
    removeListener: () => {},
    request: async ({method, params}) => {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [ACC];
      if (method === 'eth_chainId') return '0xc4';
      if (method === 'wallet_switchEthereumChain') return null;
      return rpc(method, params);
    },
  };
})();
"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 1400, 'height': 1800})
        logs = []
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
        pg.on('pageerror', lambda e: logs.append(f'pageerror: {e}'))
        await pg.add_init_script(SHIM)
        await pg.goto('http://localhost:5190/?local#spyx')
        await pg.wait_for_timeout(15000)
        if not await pg.evaluate('!!__sirocco.chain.wallet.account'):
            await pg.click('.wallet .js-connect')
        await pg.wait_for_timeout(4000)
        await pg.fill('#amount', '200')
        await pg.click('#levSeg button[data-v="2"]')
        await pg.evaluate("new MutationObserver(()=>console.log('TOAST>', document.querySelector('#toast').textContent, '| CTA>', document.querySelector('#actCta').textContent)).observe(document.body,{subtree:true,childList:true,characterData:true})")
        await pg.click('#actCta')
        for i in range(60):
            t = await pg.inner_text('#toast') if await pg.is_visible('#toast') else ''
            if 'amplified' in t or 'Refused' in t or 'refused' in t or 'rejected' in t or 'failed' in t.lower(): break
            await pg.wait_for_timeout(1000)
        print('OPEN TOAST:', t)
        await pg.wait_for_timeout(6000)
        await pg.screenshot(path='/tmp/sirocco-shots/e2e-open.png', full_page=True)
        print('\n'.join(logs[-25:]))
        print('POSITIONS:', (await pg.inner_text('#positions'))[:400])
        print('SHIELD AFTER OPEN:', await pg.evaluate("document.querySelector('.pos [data-act=shield]').value"))
        print('CIRCUITS:', (await pg.inner_text('#circuits')).replace('\n', ' | ')[:500])
        await pg.select_option('.pos [data-act="shield"]', '3')
        for i in range(30):
            t = await pg.inner_text('#toast') if await pg.is_visible('#toast') else ''
            if 'Shield on: a keeper' in t or 'refused' in t.lower(): break
            await pg.wait_for_timeout(1000)
        print('SHIELD TOAST:', t)
        await pg.wait_for_timeout(4000)
        await pg.check('.pos [data-stock]')
        await pg.click('.pos [data-act="close"]')
        for i in range(60):
            t = await pg.inner_text('#toast') if await pg.is_visible('#toast') else ''
            if 'closed' in t or 'refused' in t.lower() or 'moved' in t or 'contract' in t: break
            await pg.wait_for_timeout(1000)
        print('CLOSE TOAST:', t)
        await pg.wait_for_timeout(5000)
        await pg.screenshot(path='/tmp/sirocco-shots/e2e-close.png', full_page=False)
        print('\n'.join(l for l in logs if 'xlayer.json' not in l)[:2000])
        await b.close()
asyncio.run(main())
