import { calibrationControls } from "./calibration";
import { MapViewEventNames } from "@xyzmaps/harp-mapview/events";
import { cameraPose, lensParam } from "@xyzmaps/harp-earth";
import * as comparisonModule from "./comparison.ts";
import * as controlsStyleModule from "./controls-style.ts";
function createControls({
    lens,
    openMoon,
    map,
    setSunHour,
    setObservationTime,
    environment,
    buildings,
    roads,
    canopy,
    survey,
    lamps,
    recommended,
    water,
    shadows,
    setOceanRelief,
    source,
    getSunHour,
    togglePlaying,
    setMode,
    getMode
}: import("@xyzmaps/harp-earth/src/runtime").EarthControlsContext) {
    const style = document.createElement("style");
    style.textContent = controlsStyleModule.default;
    document.head.appendChild(style);
    const root = document.createElement("div");
    root.id = "earth-controls";
    const icons: Record<string, string> = {
        earth: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
        explore: '<path d="m16 8-2 6-6 2 2-6Z"/><circle cx="12" cy="12" r="9"/>',
        environment:
            '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
        camera: '<path d="M3 6h4l2-3h6l2 3h4a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/>',
        close: '<path d="m6 6 12 12M6 18 18 6"/>',
        expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
        collapse: '<path d="M3 8h5V3m8 0v5h5M8 21v-5H3m13 5v-5h5"/>',
        play: '<path d="m9 5 11 7-11 7Z"/>',
        pause: '<path d="M8 5v14M16 5v14"/>'
    };
    const icon = (name: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>`;
    const element = <K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement | null, className?: string | undefined, text?: string | undefined) => {
        const el = document.createElement(tag);
        if (className) el.className = className;
        if (text) el.textContent = text;
        parent!.appendChild(el);
        return el;
    };
    const button = (parent: HTMLElement | HTMLDivElement, label: string, fn: () => void | Promise<void>, glyph?: string | undefined) => {
        const b = element("button", parent);
        b.type = "button";
        if (glyph) b.innerHTML = icon(glyph);
        element("span", b, "", label);
        b.onclick = fn;
        return b;
    };
    const bar = element("nav", root, "earth-bar");
    bar.setAttribute("aria-label", "Earth map");
    const home = button(
        bar,
        "Earth",
        () => {
            closePanel();
            map.lookAt({
                target: { latitude: 23, longitude: -95 },
                zoomLevel: 2.4,
                tilt: 0,
                heading: 0
            });
        },
        "earth"
    );
    home.className = "earth-home";
    home.title = "View the whole Earth";
    home.setAttribute("aria-label", "Earth");
    let active: string | null = null;
    const panels: Record<string, {trigger: HTMLButtonElement; drawer: HTMLElement}> = {};
    function closePanel(restore = false) {
        if (!active) return;
        const item = panels[active];
        item.drawer.hidden = true;
        item.trigger.setAttribute("aria-expanded", "false");
        active = null;
        if (restore) item.trigger.focus();
    }
    function makePanel(name: string, glyph: string) {
        const trigger = button(
            bar,
            name,
            () => {
                if (active === name) {
                    closePanel();
                    return;
                }
                closePanel();
                active = name;
                if (name === "Camera") syncLens();
                drawer.hidden = false;
                trigger.setAttribute("aria-expanded", "true");
            },
            glyph
        );
        const drawer = element("div", root, "earth-drawer");
        drawer.id = "earth-panel-" + name.toLowerCase();
        drawer.hidden = true;
        drawer.setAttribute("role", "region");
        drawer.setAttribute("aria-label", name);
        trigger.setAttribute("aria-label", name);
        trigger.title = name;
        trigger.setAttribute("aria-controls", drawer.id);
        trigger.setAttribute("aria-expanded", "false");
        const heading = element("div", drawer, "earth-heading");
        element("h2", heading, "", name);
        const close = button(heading, "", () => closePanel(true), "close");
        close.setAttribute("aria-label", "Close " + name.toLowerCase());
        panels[name] = { trigger, drawer };
        return drawer;
    }
    const explore = makePanel("Explore", "explore"),
        settings = makePanel("Environment", "environment");
    const section = (parent: HTMLDivElement, title: string) => {
        const s = element("section", parent);
        element("h3", s, "", title);
        return s;
    };
    const destinations = element("div", section(explore, "Landscapes"), "earth-destinations");
    function destination(name: string, description: string, fn: () => void) {
        const b = button(destinations, name, () => {
            fn();
            closePanel();
        });
        b.className = "earth-destination";
        element("small", b, "", description);
        b.setAttribute("aria-label", name);
    }
    if (roads.stats.facilityMode) {
        const cities: [string,string,number,number,number,number,number][] = [
            ["Riyadh","Hotel district and boulevards",24.66525,46.630589,610,10500,46],
            ["Las Vegas","West Sahara and the Strip",36.1448,-115.2186,665,17000,22],
            ["Rotterdam","Greenhouses in South Holland",51.99,4.43,0,26500,15],
            ["London","The O₂ and the Thames",51.5027,.00358,5,7600,49],
            ["Boston","Logan Airport and harbor",42.36263,-71.01898,5,8400,42],
            ["Penang","Auto-City and Juru toll plaza",5.33825,100.43002,12,8800,43]
        ];
        for(const [city,description,latitude,longitude,altitude,distance,tilt] of cities){
            destination(city, description, ()=>{
                setSunHour((45+(referenceLongitude-longitude)/15)%24);
                map.lookAt({target:{latitude,longitude,altitude},distance,tilt,heading:-9});
            });
        }
    }
    destination("Campus Point", "Santa Barbara, California", () => {
        // The reference coordinates locate the eye, while harp lookAt takes a ground target.
        if (!lens.current) map.setFovCalculation({ type: "fixed", fov: 35 });
        map.lookAt({
            target: { latitude: 34.40521, longitude: -119.84416, altitude: 0 },
            distance: 475,
            tilt: 79.2,
            heading: 320.12
        });
    });
    destination("Canyon", "Arizona, USA", () => {
        setSunHour(14);
        map.lookAt({
            target: { latitude: 36.1, longitude: -112.15, altitude: 1600 },
            zoomLevel: 10.5,
            tilt: 65,
            heading: 28
        });
    });
    destination("Himalayas", "Everest region", () => {
        setSunHour(2);
        map.lookAt({
            target: { latitude: 27.9, longitude: 86.8, altitude: 4800 },
            zoomLevel: 9.5,
            tilt: 76,
            heading: 0
        });
    });
    destination("Sky", "Clouds over the Pacific", () => {
        setSunHour(12.8567);
        environment.setCloudPreset(9);
        cloudTypes.value = "9";
        setCloudEnabled(true);
        map.lookAt({
            target: { latitude: 35, longitude: -125, altitude: 0 },
            distance: 18000,
            tilt: 88,
            heading: 0
        });
    });
    button(section(explore, "Sky"), "Moon close-up", () => { closePanel(true); openMoon(); });
    const cityViews: Record<string, number[]> = {
        "New York": [40.754, -73.985, 15],
        Boston: [42.357, -71.058, 15],
        London: [51.513, -0.088, 20],
        Tokyo: [35.681, 139.767, 15]
    };
    function select(parent: HTMLElement | HTMLDivElement, label: string, options: string[][], change: (value: string) => void) {
        const field = element("div", parent, "earth-field"),
            id = "earth-" + label.toLowerCase().replaceAll(" ", "-");
        const caption = element("label", field, "", label);
        caption.htmlFor = id;
        const el = element("select", field);
        el.id = id;
        for (const [value, text] of options) {
            const opt = element("option", el, "", text);
            opt.value = value;
        }
        el.onchange = () => change(el.value);
        return el;
    }
    const camera = makePanel("Camera", "camera");
    const gallery = section(camera, "Photo comparison");
    const browse = button(gallery, "Compare photographs", async () => {
        if (browse.hasAttribute("aria-busy")) return;
        browse.setAttribute("aria-busy", "true");
        const galleryModule = await import(/* webpackChunkName: "earth-photos" */ "./photo-gallery")
            .catch(() => undefined);
        browse.removeAttribute("aria-busy");
        if (!galleryModule) galleryHint.textContent = "Could not open the gallery. Reload to try again.";
        else if (!map.disposed && active === "Camera")
            galleryModule.comparePhotos(root, { map, lens, setObservationTime, getMode, setMode, environment });
    });
    const galleryHint = element("small", gallery, "", "Earth by day, city lights from the ISS and a balloon flight. Night photos load from NASA and AirPano when selected.");
    const optics = section(camera, "Lens");
    const format = select(optics, "Sensor and projection", [
        ["map", "Map default"], ["full", "Full frame · 36 × 24 mm"],
        ["aps", "APS-C · 23.6 × 15.7 mm"], ["mft", "Micro Four Thirds"],
        ["iss", "ISS video · fitted wide angle"]
    ], () => { updateLens(); syncLens(); });
    function numeric(label: string, min: number, max: number, initial: number) {
        const row = element("label", optics, "earth-row earth-camera-value", label);
        const input = element("input", row);
        input.type = "number";
        input.min = String(min);
        input.max = String(max);
        input.step = "any";
        input.required = true;
        input.valueAsNumber = initial;
        input.oninput = updateLens;
        input.onblur = () => { if (!input.validity.valid) syncLens(); };
        return input;
    }
    const focal = numeric("Focal length (mm)", 8, 1200, 35);
    const radial = numeric("Radial correction", -0.18, 0.18, 0);
    const roll = numeric("Roll (°)", -180, 180, 0);
    const ev = numeric("Exposure (EV)", -4, 4, 0);
    const fov = element("small", optics);
    function readout() {
        const p = lens.projection;
        fov.textContent = p
            ? `Field of view · ${p.horizontal.toFixed(2)}° × ${p.vertical.toFixed(2)}°${p.cropped ? " · limited by roll" : ""}`
            : "Choose a sensor to match a photograph.";
    }
    function syncLens() {
        const value = lens.current;
        format.value = value?.format ?? "map";
        radial.parentElement!.hidden = focal.parentElement!.hidden = !value || value.format === "iss";
        roll.parentElement!.hidden = ev.parentElement!.hidden = !value;
        if (value && value.format !== "iss") focal.valueAsNumber = value.focalMm;
        else if (!focal.validity.valid) focal.valueAsNumber = 35;
        radial.valueAsNumber = value && value.format !== "iss" ? value.radial ?? 0 : 0;
        roll.valueAsNumber = value?.roll ?? 0;
        ev.valueAsNumber = value?.ev ?? 0;
        readout();
    }
    function updateLens() {
        const sensor = format.value;
        if (sensor === "map") lens.set();
        else {
            if (![roll, ev, ...(sensor === "iss" ? [] : [focal, radial])].every(i => i.validity.valid)) return;
            const settings = { roll: roll.valueAsNumber, ev: ev.valueAsNumber };
            if (sensor === "iss") lens.set({ format: sensor, ...settings });
            else if (sensor === "full" || sensor === "aps" || sensor === "mft")
                lens.set({ format: sensor, focalMm: focal.valueAsNumber, radial: radial.valueAsNumber, ...settings });
        }
        readout();
    }
    syncLens();
    map.addEventListener(MapViewEventNames.Resize, readout);

    const match = section(camera, "Reference photo");
    const photo = element("img", root, "earth-photo");
    photo.alt = "";
    root.prepend(photo);
    photo.hidden = true;
    const file = element("input", match);
    file.type = "file";
    file.accept = "image/jpeg,image/png,image/webp";
    file.setAttribute("aria-label", "Local reference photo");
    const mix = element("input", match);
    mix.type = "range";
    mix.setAttribute("aria-label", "Photo opacity");
    const remove = button(match, "Remove photo", clearPhoto);
    const notice = element("small", match);
    const calibration = calibrationControls({ map, lens }, root, match, photo, syncLens);
    function clearPhoto() {
        photo.onload = photo.onerror = null;
        if (photo.src) URL.revokeObjectURL(photo.src);
        photo.removeAttribute("src");
        photo.hidden = remove.hidden = mix.hidden = true;
        calibration.reset();
        file.value = "";
        notice.textContent = "Stays on this device. The photo and sensor are center-cropped to fill the window.";
    }
    clearPhoto();
    mix.oninput = () => { photo.style.opacity = String(mix.valueAsNumber / 100); };
    file.onchange = () => {
        const selected = file.files?.[0];
        if (!selected) return;
        photo.hidden = true;
        calibration.reset();
        if (photo.src) URL.revokeObjectURL(photo.src);
        photo.onload = () => {
            mix.value = "50";
            photo.style.opacity = ".5";
            photo.hidden = remove.hidden = mix.hidden = false;
            calibration.reset();
            notice.textContent = `${photo.naturalWidth} × ${photo.naturalHeight} · Adjust opacity to compare.`;
        };
        photo.onerror = () => { clearPhoto(); notice.textContent = "Could not open this image."; };
        photo.src = URL.createObjectURL(selected);
    };
    const cameraActions = section(camera, "Reproduce this shot");
    const link = element("input", cameraActions);
    link.readOnly = link.hidden = true;
    link.setAttribute("aria-label", "Camera link");
    const feedback = element("small", cameraActions);
    feedback.setAttribute("role", "status");
    button(cameraActions, "Copy camera link", async () => {
        link.hidden = true;
        const { latitude, longitude, altitude } = map.target;
        const pose = [latitude, longitude, altitude ?? 0, map.targetDistance, map.tilt, map.heading].join(",");
        if (!cameraPose(pose)) {
            feedback.textContent = "This view is outside the shareable camera range.";
            return;
        }
        const host = document.referrer && new URL(document.referrer);
        const path = host && host.origin === location.origin && /^\/blog\/earth\/?$/.test(host.pathname)
            ? host.pathname : location.pathname;
        const url = new URL(path, location.origin);
        url.searchParams.set("view", pose);
        url.searchParams.set("sun", String(getSunHour()));
        if (lens.current) url.searchParams.set("lens", lensParam(lens.current));
        try {
            await navigator.clipboard.writeText(url.href);
            feedback.textContent = "Copied pose, lens and solar time.";
        } catch {
            feedback.textContent = "Select and copy this link.";
            link.value = url.href;
            link.hidden = false;
            link.select();
        }
    });
    cameraActions.append(feedback);
    const cities = select(
        section(explore, "Cities"),
        "Visit a city",
        [["", "Choose a city"], ...Object.keys(cityViews).map(n => [n, n])],
        (name: string) => {
            if (!cityViews[name]) return;
            const [latitude, longitude, altitude] = cityViews[name];
            setSunHour((((12 + (-112.15 - longitude) / 15) % 24) + 24) % 24);
            map.lookAt({
                target: { latitude, longitude, altitude },
                zoomLevel: 15.5,
                tilt: 58,
                heading: 15
            });
            cities.value = "";
            closePanel();
        }
    );
    element("div", explore, "earth-help", "Drag to explore · Scroll to zoom · Right-drag to tilt");
    const sunSection = section(settings, "Daylight"),
        sunRow = element("div", sunSection, "earth-row");
    const sunLabel = element("label", sunRow, "", "Solar time at view");
    sunLabel.htmlFor = "earth-sun";
    const output = element("output", sunRow);
    output.setAttribute("for", "earth-sun");
    const slider = element("input", sunSection);
    slider.id = "earth-sun";
    slider.type = "range";
    slider.min = "0";
    slider.max = "24";
    slider.step = ".1";
    slider.setAttribute("aria-label", "Sun position over the day");
    const { referenceLongitude } = require("@xyzmaps/harp-earth");
    const localHour = (hour: number) =>
        (((hour + (map.target.longitude - referenceLongitude) / 15) % 24) + 24) % 24;
    const solarLabel = (hour: number) => {
        const minutes = Math.round(localHour(hour) * 60) % 1440;
        return (
            String(Math.floor(minutes / 60)).padStart(2, "0") +
            ":" +
            String(minutes % 60).padStart(2, "0")
        );
    };
    function updateSun(hour: number) {
        slider.value = String(localHour(hour));
        output.value = solarLabel(hour);
        slider.setAttribute("aria-valuetext", output.value + " solar time");
    }
    slider.oninput = () =>
        setSunHour(
            (((Number(slider.value) + (referenceLongitude - map.target.longitude) / 15) % 24) +
                24) %
                24
        );
    const actions = element("div", sunSection, "earth-sun-actions");
    for (const [name, hour] of [
        ["Day", 12],
        ["Night", 0]
    ] as const)
        button(actions, name, () =>
            setSunHour((((hour + (referenceLongitude - map.target.longitude) / 15) % 24) + 24) % 24)
        );
    const play = button(
        actions,
        "Animate",
        () => {
            const playing = togglePlaying();
            play.innerHTML =
                icon(playing ? "pause" : "play") + `<span>${playing ? "Pause" : "Animate"}</span>`;
            play.setAttribute(
                "aria-label",
                playing ? "Pause daylight cycle" : "Animate daylight cycle"
            );
            play.setAttribute("aria-pressed", String(playing));
            map.update();
        },
        "play"
    );
    play.setAttribute("aria-label", "Animate daylight cycle");
    play.setAttribute("aria-pressed", "false");
    function toggle(parent: HTMLElement, name: string, description: string | null, setter: (on: boolean) => void, available = true) {
        const row = element("div", parent, "earth-row earth-switch-row"),
            copy = element("span", row);
        element("span", copy, "", name);
        if (description) element("small", copy, "", description);
        const b = button(row, "", () => set(b.getAttribute("aria-pressed") !== "true"));
        b.className = "earth-switch";
        b.setAttribute("aria-label", name);
        b.setAttribute("aria-pressed", "true");
        b.disabled = !available;
        if (!available) b.title = "Unavailable on this graphics device";
        function set(on: boolean) {
            b.setAttribute("aria-pressed", String(on));
            setter(on);
        }
        return set;
    }
    const weather = section(settings, "Weather");
    const setCloudEnabled = toggle(weather, "Clouds", null, (on: boolean) => {
        environment.setClouds(on);
        cloudTypes.disabled = !on;
        quality.disabled = !on;
    });
    const cloudFields = element("div", weather);
    cloudFields.style.marginTop = "14px";
    const cloudTypes = select(
        cloudFields,
        "Cloud type",
        [["0","Historical coverage"],["forecast","NOAA forecast"], ...environment.cloudPresets.slice(1).map((p) => [
            String(p.id),
            p.name
        ])],
        value => environment.setCloudPreset(value === "forecast" ? value : Number(value))
    );
    const forecastLabel = element("div", cloudFields, "earth-help");
    forecastLabel.setAttribute("role","status");
    const quality = select(
        cloudFields,
        "Cloud quality",
        [
            ["low", "Fast"],
            ["balanced", "Balanced"],
            ["high", "Detailed"]
        ],
        environment.setCloudQuality
    );
    quality.value = environment.cloudStats.quality;
    const params = new URLSearchParams(location.search);
    const cloudParam = params.get("cloud");
    if(cloudParam==="off")setCloudEnabled(false);
    else if (cloudParam === "forecast" || environment.cloudPresets.some((p) => String(p.id) === cloudParam)) {
        cloudTypes.value=cloudParam!;
        environment.setCloudPreset(cloudParam === "forecast" ? cloudParam : Number(cloudParam));
        setCloudEnabled(true);
    }
    const layers = section(settings, "On the ground");
    const changes = new Map<string, () => void>();
    const profile = element("div", layers, "earth-row earth-profile");
    const selection = element("span", profile);
    selection.setAttribute("role", "status");
    const reset = button(profile, "Reset", () => {
        for (const restore of changes.values()) restore();
    });
    reset.setAttribute("aria-label", "Reset to recommended layers");
    function layer(parent: HTMLElement, name: string, description: string, setter: (on: boolean) => void,
        defaultOn: boolean, key?: string, available = true) {
        const target = available && defaultOn;
        const set = toggle(parent, name, description, on => {
            setter(on);
            if (on === target) changes.delete(name);
            else changes.set(name, () => set(target));
            reset.disabled = changes.size === 0;
            selection.textContent = reset.disabled ? "Recommended for this device" : "Custom layers";
        }, available);
        const requested = key && params.get(key);
        set(available && (requested === "1" || (requested !== "0" && target)));
    }
    layer(layers, "Buildings", "3D buildings at street scale", buildings.setEnabled, true);
    layer(layers, "Lights", "City lights after sunset", environment.setLights, true);
    layer(layers, "Water reflections", "Sky and moonlight on mapped water", water.setEnabled, true, "water", water.stats.supported);

    const advanced = element("details", layers, "earth-advanced");
    element("summary", advanced, "", "Advanced layers");
    element("h3", advanced, "", "Night lighting");
    layer(advanced, roads.stats.prototype ? "Regional city lights" : "Stylized night roads",
        "Light along mapped streets and buildings", roads.setEnabled, roads.stats.prototype, undefined, roads.stats.supported);
    if (roads.stats.facilityMode) layer(advanced, "Facility lighting",
        "Shops, airports, campuses and venues", roads.setFacilities, true, undefined, roads.stats.supported);
    layer(advanced, "Mapped street lights", "Individual lamps near the ground where mapped", lamps.setEnabled,
        recommended.lamps, "lamps", lamps.stats.supported);
    element("h3", advanced, "", "Local detail");
    layer(advanced, "Surveyed cities", "Measured city models where available", survey.setEnabled, false, "survey");
    layer(advanced, "Mapped architecture", "Roof shapes and façade materials from OpenStreetMap", buildings.setRoofShapes, false, "roofs");
    layer(advanced, "Sun shadows", "Nearby terrain and buildings cast shadows in daylight", shadows.setEnabled, false, "shadows");
    layer(advanced, "Tree canopy", "Measured canopy height and modeled trees", canopy.setEnabled, false, "canopy", canopy.stats.supported);
    layer(advanced, "Ocean floor", "Surveyed relief in wide views", setOceanRelief, false);
    element("div", settings, "earth-help", "Cloud shapes and daylight are simulated.");
    const comparison = comparisonModule.createComparison({
        map,
        root,
        bar,
        button,
        element,
        setMode,
        getMode,
        getSunHour,
        closePanel
    });
    const fullscreen = button(
        root,
        "",
        async () => {
            try {
                if (document.fullscreenElement) await document.exitFullscreen();
                else await document.documentElement.requestFullscreen();
            } catch {
                status.hidden = false;
                status.textContent =
                    "Fullscreen is unavailable here. Open the demo in its own tab.";
            }
        },
        "expand"
    );
    fullscreen.className = "earth-fullscreen";
    const status = element("div", root, "earth-status");
    status.setAttribute("role", "status");
    status.hidden = true;
    function updateFullscreen() {
        const on = !!document.fullscreenElement;
        fullscreen.innerHTML = icon(on ? "collapse" : "expand");
        fullscreen.setAttribute("aria-label", on ? "Exit fullscreen" : "Fullscreen");
        fullscreen.title = on ? "Exit fullscreen (Esc)" : "Fullscreen";
        fullscreen.setAttribute("aria-pressed", String(on));
        map.resize(innerWidth, innerHeight);
    }
    fullscreen.hidden = !document.fullscreenEnabled;
    document.addEventListener("fullscreenchange", updateFullscreen);
    updateFullscreen();
    const dismiss = (e: PointerEvent) => {
        if (active && !panels[active].drawer.contains(e.target as Node) && !bar.contains(e.target as Node))
            closePanel();
    };
    const keydown = (e: KeyboardEvent) => {
        if (e.key === "Escape" && active) {
            e.preventDefault();
            closePanel(true);
        }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", keydown);
    root.addEventListener("pointerdown", e => e.stopPropagation());
    root.addEventListener("wheel", e => e.stopPropagation());
    root.addEventListener("keydown", e => {
        if (e.key === "Escape") keydown(e);
        e.stopPropagation();
    });
    document.body.appendChild(root);
    const refreshSun = () => {
        updateSun(getSunHour());
        const label = environment.status.forecast || "";
        if (forecastLabel.textContent !== label) forecastLabel.textContent = label;
        forecastLabel.hidden = !label;
    };
    forecastLabel.hidden = true;
    map.addEventListener(MapViewEventNames.AfterRender, refreshSun);
    updateSun(getSunHour());
    const credits = document.createElement("details");
    credits.id = "earth-credits";
    credits.innerHTML =
        '<summary style="cursor:pointer">© OpenStreetMap · Mapbox · NASA</summary><div>Buildings: <a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> / <a href="https://openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> / <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> (ODbL). Heights vary with available data.<br>Satellite / terrain: © Mapbox. Night lights: NASA Black Marble (2016), optional VIIRS (2012, EOG / T. Hengl, CC BY 4.0). Clouds: procedural volumes with NASA Blue Marble or optional NOAA GFS global forecast coverage. Window lighting and optional road highlights are illustrative. <a href="resources/earth/credits.html" target="_blank" rel="noopener">Sources</a></div>';
    const surveyCredit=element("a",credits.querySelector("summary"));
    surveyCredit.target="_blank";surveyCredit.rel="noopener";
    let lastSurvey="";
    const syncSurveyCredit=()=>{const credit=survey.stats.visible?survey.stats.credit:"";if(lastSurvey===credit)return;lastSurvey=credit;surveyCredit.textContent=lastSurvey?" · "+lastSurvey:"";surveyCredit.href=survey.stats.url;};
    map.addEventListener(MapViewEventNames.AfterRender,syncSurveyCredit);
    const terrainCredits = element("span", credits.querySelector("summary"));
    function updateTerrainCredits() {
        terrainCredits.replaceChildren();
        const add = (label: string, href: string) => {
            const link = document.createElement("a");
            link.href = href;
            link.target = "_blank";
            link.rel = "noopener";
            link.textContent = label;
            terrainCredits.append(" · ", link);
        };
        if (new URLSearchParams(location.search).get("imagery") === "worldcover") {
            add("© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium", "https://esa-worldcover.org/en/data-access");
            add("CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/");
        }
        if (new URLSearchParams(location.search).get("imagery") === "swissimage")
            add("© swisstopo", "https://www.swisstopo.admin.ch/en/faq-free-geodata");
        const selected = require("@xyzmaps/harp-earth").imagerySources[new URLSearchParams(location.search).get("imagery") ?? ""];
        if (selected?.credit) add(selected.credit, selected.creditUrl);
        if (source.worldTerrain) add("© Mapterhorn", "https://mapterhorn.com/attribution/");
        if (source.terrainDetail) add("USGS 3DEP", "https://www.usgs.gov/3d-elevation-program");
    }
    updateTerrainCredits();
    document.body.appendChild(credits);
    return {
        updateSun,
        syncMode: comparison.syncMode,
        dispose() {
            document.removeEventListener("fullscreenchange", updateFullscreen);
            document.removeEventListener("pointerdown", dismiss);
            document.removeEventListener("keydown", keydown);
            map.removeEventListener(MapViewEventNames.AfterRender, refreshSun);
            map.removeEventListener(MapViewEventNames.Resize, readout);
            clearPhoto();
            calibration.dispose();
            comparison.dispose();
            root.remove();
            map.removeEventListener(MapViewEventNames.AfterRender,syncSurveyCredit);
            credits.remove();
            style.remove();
        }
    };
}
export { createControls };
