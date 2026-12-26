import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Aircraft,
  Centre,
  IssFix,
  WindyLayer,
  distanceNm,
  fetchAircraft,
  fetchIss,
  isMilitary,
  onGround,
  searchPlace,
  vesselFinderUrl,
  windyUrl,
} from './api';

type System = 'aircraft' | 'ships' | 'windy' | 'iss';

const HOME: Centre = { lat: 51.455, lon: 0.118, label: 'Welling, SE London' };

const PRESETS: Centre[] = [
  HOME,
  { lat: 51.5, lon: 0.9, label: 'Thames Estuary' },
  { lat: 51.13, lon: 1.42, label: 'Dover Strait' },
  { lat: 51.47, lon: -0.454, label: 'Heathrow' },
  { lat: 51.75, lon: -1.583, label: 'RAF Brize Norton' },
  { lat: 50.8, lon: -1.1, label: 'Portsmouth / Solent' },
];

const RANGES = [25, 60, 120, 250];
const WINDY_LAYERS: Array<{ id: WindyLayer; label: string }> = [
  { id: 'wind', label: 'Wind' },
  { id: 'rain', label: 'Rain radar' },
  { id: 'temp', label: 'Temperature' },
  { id: 'pressure', label: 'Pressure' },
  { id: 'waves', label: 'Waves' },
  { id: 'clouds', label: 'Clouds' },
];

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`radar-room:${key}`);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(`radar-room:${key}`, JSON.stringify(value));
  } catch {
    /* private mode etc. — non-fatal */
  }
}

export default function App() {
  const [system, setSystem] = useState<System>('aircraft');
  const [centre, setCentre] = useState<Centre>(() => load('centre', HOME));
  const [spots, setSpots] = useState<Centre[]>(() => load('spots', []));
  const [rangeNm, setRangeNm] = useState(60);
  const [militaryOnly, setMilitaryOnly] = useState(false);
  const [hideGround, setHideGround] = useState(true);
  const [moveMode, setMoveMode] = useState(false);
  const [aircraft, setAircraft] = useState<Aircraft[]>([]);
  const [lockedHex, setLockedHex] = useState<string | null>(null);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [lastSweep, setLastSweep] = useState<Date | null>(null);
  const [shipSource, setShipSource] = useState<'vesselfinder' | 'voyageradar'>('vesselfinder');
  const [windyLayer, setWindyLayer] = useState<WindyLayer>('wind');
  const [iss, setIss] = useState<IssFix | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Centre[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const mapElRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => save('centre', centre), [centre]);
  useEffect(() => save('spots', spots), [spots]);

  const moveTo = useCallback((c: Centre) => {
    setCentre(c);
    setResults([]);
    setQuery('');
    setNotice(`Centre moved: ${c.label}`);
  }, []);

  // --- Leaflet map (aircraft + ISS share it) ---
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const map = L.map(mapElRef.current, { zoomControl: true }).setView(
      [centre.lat, centre.lon],
      9,
    );
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
      maxZoom: 18,
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    mapRef.current?.setView([centre.lat, centre.lon], mapRef.current.getZoom());
  }, [centre]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const onClick = (e: L.LeafletMouseEvent) => {
      if (!moveMode) return;
      moveTo({
        lat: e.latlng.lat,
        lon: e.latlng.lng,
        label: `${e.latlng.lat.toFixed(3)}, ${e.latlng.lng.toFixed(3)}`,
      });
      setMoveMode(false);
    };
    map.on('click', onClick);
    return () => {
      map.off('click', onClick);
    };
  }, [moveMode, moveTo]);

  // --- Aircraft feed: poll every 15s while the aircraft system is up ---
  useEffect(() => {
    if (system !== 'aircraft') return;
    let stop = false;
    const controller = new AbortController();
    const sweep = async () => {
      try {
        const ac = await fetchAircraft(centre, rangeNm, controller.signal);
        if (stop) return;
        setAircraft(ac);
        setFeedError(null);
        setLastSweep(new Date());
      } catch (err) {
        if (stop || (err as Error).name === 'AbortError') return;
        setFeedError(
          'Aircraft feed unreachable — is the ADS-B proxy running? See README.',
        );
      }
    };
    sweep();
    const id = setInterval(sweep, 15_000);
    return () => {
      stop = true;
      controller.abort();
      clearInterval(id);
    };
  }, [system, centre, rangeNm]);

  // --- ISS feed ---
  useEffect(() => {
    if (system !== 'iss') return;
    let stop = false;
    const controller = new AbortController();
    const tick = async () => {
      try {
        const fix = await fetchIss(controller.signal);
        if (!stop) setIss(fix);
      } catch {
        /* keep last fix */
      }
    };
    tick();
    const id = setInterval(tick, 5_000);
    return () => {
      stop = true;
      controller.abort();
      clearInterval(id);
    };
  }, [system]);

  const visible = useMemo(
    () =>
      aircraft.filter((a) => {
        if (militaryOnly && !isMilitary(a)) return false;
        if (!militaryOnly && hideGround && onGround(a)) return false;
        return true;
      }),
    [aircraft, militaryOnly, hideGround],
  );
  const militaryCount = useMemo(() => aircraft.filter(isMilitary).length, [aircraft]);
  const locked = visible.find((a) => a.hex === lockedHex) ?? null;

  // --- Draw contacts ---
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();
    L.circleMarker([centre.lat, centre.lon], {
      radius: 5,
      color: '#7dffb0',
      weight: 2,
      fillOpacity: 0.9,
    })
      .bindTooltip(centre.label)
      .addTo(layer);
    L.circle([centre.lat, centre.lon], {
      radius: rangeNm * 1852,
      color: '#2e7d4f',
      weight: 1,
      fillOpacity: 0.04,
    }).addTo(layer);

    if (system === 'aircraft') {
      for (const a of visible) {
        const mil = isMilitary(a);
        const icon = L.divIcon({
          className: 'contact-icon',
          html: `<div class="plane ${mil ? 'mil' : ''} ${a.hex === lockedHex ? 'locked' : ''}" style="transform: rotate(${(a.track ?? 0) - 45}deg)">✈</div>`,
          iconSize: [18, 18],
          iconAnchor: [9, 9],
        });
        L.marker([a.lat!, a.lon!], { icon })
          .on('click', () => setLockedHex(a.hex))
          .bindTooltip(
            `${(a.flight ?? a.r ?? a.hex).trim()}${a.t ? ` · ${a.t}` : ''}${mil ? ' · MILITARY' : ''}`,
          )
          .addTo(layer);
      }
    }
    if (system === 'iss' && iss) {
      L.marker([iss.lat, iss.lon], {
        icon: L.divIcon({
          className: 'contact-icon',
          html: '<div class="iss-icon">🛰</div>',
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        }),
      })
        .bindTooltip('ISS')
        .addTo(layer);
    }
  }, [visible, centre, rangeNm, system, iss, lockedHex]);

  const findMilitary = () => {
    setMilitaryOnly(true);
    setHideGround(false); // parked military aircraft count too
    setRangeNm(250);
    setSystem('aircraft');
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setNotice('Geolocation is not available in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        moveTo({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          label: 'My location',
        }),
      () => setNotice('Location permission denied — centre unchanged.'),
      { timeout: 10_000 },
    );
  };

  const doSearch = async () => {
    if (!query.trim()) return;
    try {
      const found = await searchPlace(query.trim());
      if (found.length === 0) setNotice(`No place found for “${query}”.`);
      else if (found.length === 1) moveTo(found[0]);
      else setResults(found);
    } catch {
      setNotice('Place search failed — try again in a moment.');
    }
  };

  const saveSpot = () => {
    if (spots.some((s) => s.label === centre.label)) return;
    setSpots([...spots, centre]);
    setNotice(`Saved spot: ${centre.label}`);
  };

  return (
    <div className="room">
      <header className="panel header">
        <h1>
          RADAR ROOM <span className="lamp on" aria-hidden />
        </h1>
        <div className="centre-readout">
          CENTRE {centre.label} · {centre.lat.toFixed(3)}, {centre.lon.toFixed(3)}
        </div>
        <nav className="systems" aria-label="Systems">
          {(
            [
              ['aircraft', '✈ AIRCRAFT'],
              ['ships', '⚓ SHIPS'],
              ['windy', '🌦 WINDY'],
              ['iss', '🛰 ISS'],
            ] as Array<[System, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              className={`master ${system === id ? 'active' : ''}`}
              onClick={() => setSystem(id)}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      <section className="panel controls">
        <div className="control-group">
          <span className="plate">JUMP TO</span>
          {PRESETS.map((p) => (
            <button key={p.label} className="key" onClick={() => moveTo(p)}>
              {p.label}
            </button>
          ))}
          {spots.map((s) => (
            <button key={s.label} className="key saved" onClick={() => moveTo(s)}>
              ★ {s.label}
            </button>
          ))}
          <button className="key" onClick={saveSpot}>
            + Save centre
          </button>
        </div>

        <div className="control-group">
          <span className="plate">MOVE CENTRE</span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && doSearch()}
            placeholder="Type a place…"
            aria-label="Search for a place"
          />
          <button className="key" onClick={doSearch}>
            Search
          </button>
          <button
            className={`toggle ${moveMode ? 'on' : ''}`}
            onClick={() => setMoveMode(!moveMode)}
            aria-pressed={moveMode}
          >
            <span className="switch" /> Tap map to move
          </button>
          <button className="key" onClick={useMyLocation}>
            ◎ Use my location
          </button>
          {results.map((r) => (
            <button key={`${r.lat},${r.lon}`} className="key" onClick={() => moveTo(r)}>
              {r.label}
            </button>
          ))}
        </div>

        {system === 'aircraft' && (
          <div className="control-group">
            <span className="plate">AIRCRAFT</span>
            <button
              className={`toggle ${militaryOnly ? 'on' : ''}`}
              onClick={() => {
                setMilitaryOnly(!militaryOnly);
                if (!militaryOnly) setHideGround(false);
              }}
              aria-pressed={militaryOnly}
            >
              <span className="switch" /> Military only
            </button>
            <button
              className={`toggle ${hideGround ? 'on' : ''}`}
              onClick={() => setHideGround(!hideGround)}
              aria-pressed={hideGround}
            >
              <span className="switch" /> Hide on ground
            </button>
            <span className="plate">RANGE</span>
            {RANGES.map((r) => (
              <button
                key={r}
                className={`key ${rangeNm === r ? 'active' : ''}`}
                onClick={() => setRangeNm(r)}
              >
                {r} nm
              </button>
            ))}
            <button className="guarded" onClick={findMilitary}>
              FIND MILITARY — 250 NM SWEEP
            </button>
          </div>
        )}

        {system === 'ships' && (
          <div className="control-group">
            <span className="plate">SHIP SOURCE</span>
            <button
              className={`key ${shipSource === 'vesselfinder' ? 'active' : ''}`}
              onClick={() => setShipSource('vesselfinder')}
            >
              VesselFinder
            </button>
            <button
              className={`key ${shipSource === 'voyageradar' ? 'active' : ''}`}
              onClick={() => setShipSource('voyageradar')}
            >
              Voyage Radar
            </button>
            <a
              className="key link"
              href={`https://www.marinetraffic.com/en/ais/home/centerx:${centre.lon}/centery:${centre.lat}/zoom:10`}
              target="_blank"
              rel="noreferrer"
            >
              MarineTraffic ↗
            </a>
            <a
              className="key link"
              href="https://www.myshiptracking.com/"
              target="_blank"
              rel="noreferrer"
            >
              MyShipTracking ↗
            </a>
          </div>
        )}

        {system === 'windy' && (
          <div className="control-group">
            <span className="plate">WINDY LAYER</span>
            {WINDY_LAYERS.map((l) => (
              <button
                key={l.id}
                className={`key ${windyLayer === l.id ? 'active' : ''}`}
                onClick={() => setWindyLayer(l.id)}
              >
                {l.label}
              </button>
            ))}
          </div>
        )}
      </section>

      <main className="panel scope">
        {(system === 'aircraft' || system === 'iss') && (
          <>
            <div ref={mapElRef} className="map" />
            <div className="sweep" aria-hidden />
            {system === 'aircraft' && militaryOnly && visible.length === 0 && !feedError && (
              <div className="scope-message">
                No military contacts in range — widen the range or jump to RAF
                Brize Norton.
              </div>
            )}
            {feedError && <div className="scope-message error">{feedError}</div>}
          </>
        )}
        {system === 'ships' &&
          (shipSource === 'vesselfinder' ? (
            <iframe
              key={vesselFinderUrl(centre)}
              title="VesselFinder AIS ship map"
              src={vesselFinderUrl(centre)}
              className="embed"
            />
          ) : (
            <iframe
              key={`vr-${centre.lat}-${centre.lon}`}
              title="Voyage Radar ship map"
              src={`https://www.voyageradar.com/?lat=${centre.lat}&lon=${centre.lon}&zoom=10`}
              className="embed"
            />
          ))}
        {system === 'windy' && (
          <iframe
            key={windyUrl(centre, windyLayer)}
            title="Windy weather map"
            src={windyUrl(centre, windyLayer)}
            className="embed"
          />
        )}
      </main>

      <aside className="panel instruments">
        <div className="gauge">
          <span className="gauge-label">CONTACTS</span>
          <span className="gauge-value">{system === 'aircraft' ? visible.length : '—'}</span>
        </div>
        <div className="gauge amber">
          <span className="gauge-label">MILITARY</span>
          <span className="gauge-value">{system === 'aircraft' ? militaryCount : '—'}</span>
        </div>
        <div className="gauge">
          <span className="gauge-label">RANGE</span>
          <span className="gauge-value">{rangeNm} nm</span>
        </div>
        <div className="gauge">
          <span className="gauge-label">LAST SWEEP</span>
          <span className="gauge-value small">
            {lastSweep ? lastSweep.toLocaleTimeString('en-GB') : '—'}
          </span>
        </div>

        {system === 'iss' && iss && (
          <div className="readout">
            <h2>ISS</h2>
            <p>Altitude {iss.altitudeKm.toFixed(0)} km</p>
            <p>Velocity {iss.velocityKmh.toFixed(0)} km/h</p>
            <p>
              Distance from centre{' '}
              {(distanceNm(centre, iss.lat, iss.lon) * 1.852).toFixed(0)} km
            </p>
          </div>
        )}

        {locked && (
          <div className="readout">
            <h2>🔒 {(locked.flight ?? locked.r ?? locked.hex).trim()}</h2>
            <p>
              {locked.t ?? 'Type unknown'} · {locked.r ?? 'no registration'}
              {isMilitary(locked) ? ' · MILITARY' : ''}
            </p>
            <p>
              {onGround(locked)
                ? 'On ground'
                : `${locked.alt_baro ?? '—'} ft · ${locked.gs?.toFixed(0) ?? '—'} kt · hdg ${locked.track?.toFixed(0) ?? '—'}°`}
            </p>
            <p>
              {distanceNm(centre, locked.lat!, locked.lon!).toFixed(1)} nm from centre
              {locked.squawk ? ` · squawk ${locked.squawk}` : ''}
            </p>
            <button className="key" onClick={() => setLockedHex(null)}>
              Release lock
            </button>
          </div>
        )}

        {system === 'aircraft' && (
          <ul className="contact-list">
            {visible
              .slice()
              .sort(
                (a, b) =>
                  distanceNm(centre, a.lat!, a.lon!) - distanceNm(centre, b.lat!, b.lon!),
              )
              .slice(0, 40)
              .map((a) => (
                <li key={a.hex}>
                  <button
                    className={isMilitary(a) ? 'mil' : ''}
                    onClick={() => setLockedHex(a.hex)}
                  >
                    {(a.flight ?? a.r ?? a.hex).trim()} {a.t ?? ''} ·{' '}
                    {distanceNm(centre, a.lat!, a.lon!).toFixed(0)} nm
                    {onGround(a) ? ' · ground' : ''}
                  </button>
                </li>
              ))}
            {visible.length === 0 && !feedError && (
              <li className="empty">
                {militaryOnly
                  ? 'No military contacts in range.'
                  : 'No contacts in range.'}
              </li>
            )}
          </ul>
        )}
        {notice && <p className="notice">{notice}</p>}
      </aside>

      <footer className="panel footer">
        Aircraft data © adsb.lol contributors (ODbL) · Ships © VesselFinder /
        Voyage Radar · Weather © Windy.com · Map © OpenStreetMap contributors,
        © CARTO · Personal use — check provider terms before public deployment.
      </footer>
    </div>
  );
}
