# Starlink Health Card

A Home Assistant dashboard card for the built-in [Starlink](https://www.home-assistant.io/integrations/starlink) integration.

Collapsed, it shows whether the connection is healthy and why. Expanded, it shows a timeline of outages, obstructions and restarts, then ping and drops, throughput and power on the same time axis, with active alerts and totals below. Tap a chart to open its history. The card only reads; it can't restart or stow the dish.

## Install

You need the Starlink integration set up first, and Home Assistant 2026.12 or newer. Newer versions also provide the connection state, sky obstruction and more alerts, which the card shows when they exist.

**By hand:** copy `dist/ha-starlink-card.js` to `/config/www/`, then add `/local/ha-starlink-card.js` as a JavaScript module under Settings → Dashboards → ⋮ → Resources.

**HACS:** add the repository as a custom repository of type Dashboard. HACS only accepts repositories hosted on GitHub.

Then refresh the browser and choose **Edit → Add card → Starlink Health**.

## Options

All options are in the card's editor. With one dish, none are needed.

| Option | Default | |
|---|---|---|
| `device_id` | the only dish | Which dish to show |
| `name` | device name | |
| `expanded` | `false` | Start expanded. After that, each browser remembers its own state |
| `show` | all | Elements in the expanded view: `timeline`, `ping`, `throughput`, `power`, `alerts`, `status`. An empty list leaves only the header. The verdict always uses all the data |
| `history_hours` | 24 | Time range of the charts, 1 to 240. Home Assistant keeps 10 days unless you change the recorder |
| `color_scheme` | `default` | `default`, `theme` (Home Assistant theme), `colorblind` or `custom` |
| `color_ping`, `color_drops`, `color_download`, `color_upload`, `color_power`, `color_good`, `color_watch`, `color_problem` | default scheme | Used by the `custom` scheme: `[red, green, blue]` or `'#rrggbb'` |
| `icon_healthy`, `icon_watch`, `icon_unhealthy` | built in | Header icons, such as `mdi:check-circle` |
| `ping_watch`, `ping_problem` | 80, 150 | Ping in ms, 15-minute average |
| `drops_watch`, `drops_problem` | 1, 5 | Dropped pings in %, 15-minute average |
| `obstruction_watch`, `obstruction_problem` | 0.5, 2 | Obstructed part of the sky in % |

The verdict is about the present: past outages stay in the timeline and don't change it. A stowed or sleeping dish is shown in gray and doesn't count as downtime. Time without any data, such as a power cut, is marked "No data" and isn't counted as downtime either.

The integration checks the dish every 5 seconds, so shorter outages can be missed.

Text and background colors follow the theme. A theme can also override the scheme's colors by setting `--starlink-ping-color` and so on, with the same names as the `color_` options. Colors picked in the `custom` scheme take priority.
