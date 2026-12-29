import {expect,test} from '@playwright/test';

const vietnamese=/[ăâđêôơưĂÂĐÊÔƠƯ\u1ea0-\u1ef9]/;

test('home removes weekly board, makes no weekly requests, keeps main leaderboard working and rank header single-line',async({page})=>{
  const weeklyRequests:string[]=[];
  const boardRequests:string[]=[];
  await page.route('**/api/weekly-leaderboard*',async route=>{
    weeklyRequests.push(route.request().url());
    await route.abort();
  });
  await page.route('**/api/leaderboard?*',async route=>{
    const url=new URL(route.request().url());
    const size=url.searchParams.get('size');
    boardRequests.push(size??'');
    await route.fulfill({json:{rows:size==='2'
      ? [{name:'TwoPlayer',timeMs:3450}]
      : [{name:'<b>Player</b>',timeMs:12345}]}});
  });
  await page.route('**/api/player',async route=>{
    await route.fulfill({json:{id:'p1',token:'t1',name:'Tester'}});
  });
  await page.route(/^http:\/\/127\.0\.0\.1:4173\/(?:\?.*)?$/,async route=>{
    const response=await route.fetch();
    const html=(await response.text()).replace('</head>','<meta name="rubik-lan" content="1" /></head>');
    await route.fulfill({response,body:html});
  });

  const assertSingleLineRank=async()=>{
    const metrics=await page.locator('.practice-community .leaderboard-table th').first().evaluate(cell=>{
      const range=document.createRange();
      range.selectNodeContents(cell);
      const lines=range.getClientRects().length;
      return {lines,overflow:cell.scrollWidth>cell.clientWidth+1};
    });
    expect(metrics.lines).toBe(1);
    expect(metrics.overflow).toBe(false);
  };

  for(const lang of ['vi','en'] as const){
    await page.setViewportSize({width:1280,height:900});
    await page.goto('/?lang='+lang);
    await expect(page.locator('#weekly-board')).toHaveCount(0);
    await expect(page.locator('#weekly-size')).toHaveCount(0);
    await expect(page.locator('#weekly-period')).toHaveCount(0);
    await expect(page.locator('#weekly-rows')).toHaveCount(0);
    await expect(page.locator('#weekly-status')).toHaveCount(0);
    await expect(page.locator('#leaderboard-size option')).toHaveText(['2×2','3×3']);
    await expect(page.locator('#leaderboard-rows')).toContainText('<b>Player</b>');
    await expect(page.locator('#leaderboard-rows b')).toHaveCount(0);
    await expect(page.locator('#leaderboard-rows')).toContainText('12.34');
    await expect(page.locator('#leaderboard-message')).not.toContainText('Top 10 lượt giải');
    await expect(page.locator('#leaderboard-message')).not.toContainText('Top 10 solves');
    await assertSingleLineRank();

    await page.selectOption('#leaderboard-size','2');
    await expect(page.locator('#leaderboard-rows')).toContainText('TwoPlayer');
    await expect(page.locator('#leaderboard-rows')).toContainText('3.45');

    // Empty leaderboard message collapses without extra margin.
    await page.locator('#leaderboard-message').evaluate(node=>{node.textContent='';});
    const emptyStyle=await page.locator('#leaderboard-message').evaluate(node=>{
      const s=getComputedStyle(node);
      return {display:s.display,marginTop:s.marginTop,marginBottom:s.marginBottom};
    });
    expect(emptyStyle).toEqual({display:'none',marginTop:'0px',marginBottom:'0px'});

    if(lang==='en'){
      const mainText=await page.locator('main').innerText();
      expect(mainText).not.toMatch(vietnamese);
    }

    await page.setViewportSize({width:390,height:844});
    await assertSingleLineRank();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }

  expect(weeklyRequests).toHaveLength(0);
  expect(boardRequests).toContain('3');
  expect(boardRequests).toContain('2');
});
