"""Inspect publicly selectable route/stop indicators and the official GITS stop screen."""
from collect_public import BASE, GITS, fetch, session

client = session()
for tab in ('IC0301', 'IC0302'):
    fetch(client, 'POST', BASE + '/pivotIndi/indiInfoAjax.do', f'stcis_{tab}_metadata.source.json',
          dict(siteGb='P', indiClss='IC03', indiSel=tab))
fetch(client, 'GET', GITS + 'routeByBusStop.do', 'gits_routeByBusStop_page.source.html')
