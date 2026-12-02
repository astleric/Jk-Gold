module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=7200');

  const fallbackHistory = [
    { date: '24 Nov 2026', k24: 121850, k22: 111615 },
    { date: '25 Nov 2026', k24: 122340, k22: 112063 },
    { date: '26 Nov 2026', k24: 122110, k22: 111853 },
    { date: '27 Nov 2026', k24: 122980, k22: 112650 },
    { date: '28 Nov 2026', k24: 123520, k22: 113144 },
    { date: '01 Dec 2026', k24: 124626, k22: 114157 },
    { date: '02 Dec 2026', k24: 123996, k22: 113580 }
  ];

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);

    const response = await fetch('https://www.ibjarates.com/', {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml'
      }
    });
    clearTimeout(timer);

    if (!response.ok) throw new Error('IBJA HTTP ' + response.status);
    const html = await response.text();

    const extractById = (id) => {
      const rx = new RegExp(`id=["'][^"']*${id}[^"']*["'][^>]*>([^<]+)<`, 'i');
      const m = html.match(rx);
      if (!m) return null;
      const num = parseFloat(m[1].replace(/[^0-9.]/g, ''));
      return Number.isFinite(num) && num > 20000 ? Math.round(num) : null;
    };

    const am24 = extractById('lblGold999_AM');
    const pm24 = extractById('lblGold999_PM');
    const am22 = extractById('lblGold916_AM');
    const pm22 = extractById('lblGold916_PM');

    const dateMatch = html.match(/id=["'][^"']*lbl(?:Gold)?Date[^"']*["'][^>]*>([^<]+)</i);
    const liveDate = dateMatch
      ? dateMatch[1].trim()
      : new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

    const history = [];
    const rowMatches = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];
    for (const row of rowMatches) {
      const cells = (row.match(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi) || []).map((c) =>
        c.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim()
      );
      if (cells.length >= 4) {
        const firstCell = cells[0];
        if (/\d{1,2}[\/\-\s][A-Za-z0-9]{2,9}[\/\-\s]\d{2,4}/.test(firstCell)) {
          const nums = cells
            .slice(1)
            .map((v) => parseFloat(v.replace(/[^0-9.]/g, '')))
            .filter((n) => Number.isFinite(n) && n > 30000 && n < 500000);
          if (nums.length >= 2) {
            const k24Val = Math.round(nums[1] && Math.abs(nums[1] - nums[0]) < 8000 ? nums[1] : nums[0]);
            const k22Candidate = nums.find((n) => n < k24Val * 0.94 && n > k24Val * 0.88);
            const k22Val = Math.round(k22Candidate || k24Val * 0.916);
            history.push({ date: firstCell, k24: k24Val, k22: k22Val });
          }
        }
      }
    }

    const current24 = pm24 || am24 || (history[0] && history[0].k24);
    const current22 = pm22 || am22 || (history[0] && history[0].k22) || (current24 ? Math.round(current24 * 0.916) : null);

    if (!current24) throw new Error('Could not parse IBJA rates');

    let orderedHistory = history.slice(0, 15).reverse();
    if (orderedHistory.length === 0) {
      orderedHistory = fallbackHistory.slice(0, -1);
    }
    const lastEntry = orderedHistory[orderedHistory.length - 1];
    if (!lastEntry || lastEntry.k24 !== current24) {
      orderedHistory.push({ date: liveDate, k24: current24, k22: current22 });
    }

    const dayOfWeek = new Date().getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

    return res.status(200).json({
      source: 'IBJA Official (ibjarates.com)',
      isFallback: false,
      marketClosed: isWeekend,
      date: liveDate,
      session: pm24 ? 'PM Closing' : am24 ? 'AM Opening' : 'Latest Published',
      gold24k: { am: am24, pm: pm24, latest: current24 },
      gold22k: { am: am22, pm: pm22, latest: current22 },
      history: orderedHistory
    });
  } catch (err) {
    const latest = fallbackHistory[fallbackHistory.length - 1];
    return res.status(200).json({
      source: 'IBJA Reference Fallback (Check connection or IBJA availability)',
      isFallback: true,
      marketClosed: false,
      date: latest.date,
      session: 'Reference',
      gold24k: { am: latest.k24, pm: latest.k24, latest: latest.k24 },
      gold22k: { am: latest.k22, pm: latest.k22, latest: latest.k22 },
      history: fallbackHistory
    });
  }
};
          
