import { sensorHeight, type EarthControlsContext } from "@xyzmaps/harp-earth";
import { MapViewEventNames } from "@xyzmaps/harp-mapview/events";
import epic from "./epic.json";
import astronauts from "./astronauts.json";

const balloon = {
    id: "moscow", name: "Moscow · balloon",
    page: "https://www.airpano.com/360photo/Stratosphere-night/",
    image: "https://www.airpano.com/files/stratosphere-night/images/image1.jpg"
};
const cityDistance = (km: number) => km * 1000 * 480 / 854 / (2 * Math.tan(Math.PI / 9));

export function comparePhotos(root: HTMLElement,
    { map, lens, setObservationTime, getMode, setMode, environment }: Pick<EarthControlsContext,
        "map" | "lens" | "setObservationTime" | "getMode" | "setMode" | "environment">) {
    const pose = { target: map.target.clone(), distance: map.targetDistance, tilt: map.tilt, heading: map.heading };
    const previous = lens.current, mode = getMode();
    const clouds = environment.uniforms.cloudsEnabled.value > 0;
    const lights = environment.uniforms.lightsEnabled.value > 0;
    const dialog = document.createElement("dialog");
    dialog.className = "earth-epic";
    dialog.setAttribute("aria-label", "Photograph comparison");
    dialog.innerHTML = `
        <div class="epic-photo"><img alt="" referrerpolicy="no-referrer"></div>
        <div class="epic-divider" aria-hidden="true">↔</div>
        <input type="range" value="50" aria-label="Photo share">
        <header><span>NASA EPIC</span><span>Live simulation</span></header>
        <footer>
            <div><select aria-label="Reference photograph"></select><button type="button">Done</button></div>
            <a target="_blank" rel="noopener noreferrer">Original ↗</a>
            <a class="credit" href="https://doi.org/10.5281/zenodo.7686421" target="_blank" rel="noopener noreferrer">Cities at Night ↗</a>
            <small role="status"></small>
        </footer>`;
    const select = dialog.querySelector("select")!;
    const range = dialog.querySelector("input")!;
    const image = dialog.querySelector("img")!;
    const status = dialog.querySelector("small")!;
    const source = dialog.querySelector("a")!;
    const close = dialog.querySelector("button")!;
    const labels = dialog.querySelectorAll<HTMLElement>("header span");
    const credit = dialog.querySelector<HTMLAnchorElement>(".credit")!;
    function group(label: string) {
        const section = document.createElement("optgroup");
        section.label = label;
        select.append(section);
        return section;
    }
    const daylight = group("Whole Earth · NASA EPIC");
    for (const view of epic.views) {
        const label = ["Indian", "Pacific"].includes(view.name) ? view.name + " Ocean" : view.name;
        daylight.append(new Option(label, view.id));
    }
    group("High altitude · AirPano").append(new Option(balloon.name, balloon.id));
    const cities = group("Cities at night · NASA ISS");
    const unpaired = group("Original photos only · uncertain alignment");
    for (const view of astronauts) {
        const repeated = astronauts.some(v => v.name === view.name && v !== view);
        const label = repeated ? view.name + " · " + view.id.split("-").pop() : view.name;
        (view.matrix ? cities : unpaired).append(new Option(label, view.id));
    }
    let city: typeof astronauts[number] | undefined;
    let caption = "";
    function split() {
        const percent = range.hidden ? 100 : range.valueAsNumber;
        labels[0].style.visibility = percent === 0 || image.hidden ? "hidden" : "";
        labels[1].style.visibility = percent === 100 && !image.hidden ? "hidden" : "";
        dialog.style.setProperty("--split", percent + "%");
        range.setAttribute("aria-valuetext", percent + "% photograph on the left");
    }
    // Terrain can change the distance to the center of the image after the first render.
    let lastScale = 0;
    function projectCity() {
        if (!city?.matrix || image.hidden || map.targetDistance <= 0) return;
        // A hillside at the center can sit hundreds of meters above the lights.
        const relief = city.lightAltitude === undefined ? 0 :
            Math.max(0, (map.target.altitude ?? 0) - city.lightAltitude);
        const scale = map.focalLength / (map.targetDistance + relief);
        if (Math.abs(scale - lastScale) < scale * 0.0001) return;
        lastScale = scale;
        image.style.transform = "matrix(" + city.matrix.map(v => v * scale).join(",") + ")";
    }
    function frame() {
        const { clientWidth: width, clientHeight: height } = map.canvas;
        if (!width || !height || range.hidden) return;
        const sensor = sensorHeight("full", width / height);
        if (city?.matrix) {
            // Match the central 854 x 480 study footprint. CSS projects the original
            // image directly without reading cross-origin pixels or copying a texture.
            const scale = Math.max(width, height * 854 / 480) / (city.km * 1000);
            const focalMm = sensor * scale * cityDistance(city.km) / height;
            lens.set({ format: "full", focalMm });
        } else if (select.value === balloon.id) {
            // AirPano calibration uses an 800 x 554 crop and a 400 px distortion radius.
            const mm = sensor * Math.max(width / 800, height / 554) / height;
            lens.set({ format: "full", focalMm: mm * 236.17843, roll: 2.15323,
                radial: 0.00410958 * (36 ** 2 + 24 ** 2) / (800 * mm) ** 2 });
        } else {
            const size = Math.min(width, width >= 1.5 * height ? height * 0.9 : Math.max(height * 0.58, height - 212));
            const gate = 2 * Math.tan(epic.fov * Math.PI / 360);
            const focalMm = Math.max(8, sensor * size / (height * gate));
            lens.set({ format: "full", focalMm });
            image.style.width = height * focalMm / sensor * gate + "px";
        }
    }
    function choose() {
        const id = select.value;
        const globe = epic.views.find(v => v.id === id);
        city = astronauts.find(v => v.id === id);
        status.textContent = "Loading photograph…";
        image.hidden = range.disabled = true;
        lastScale = 0;
        image.removeAttribute("style");
        range.hidden = !!city && !city.matrix;
        credit.hidden = !city?.matrix;
        image.className = city ? city.matrix ? "registered" : "original" : globe ? "" : "balloon";
        split();
        frame();
        environment.setClouds(!!globe && clouds);
        environment.setLights(globe ? lights : true);
        let url: string;
        if (globe) {
            const date = id.slice(0, 8).replace(/(....)(..)(..)/, "$1-$2-$3");
            setObservationTime(Date.parse(date + "T" + globe.utc + "Z"));
            map.lookAt({ target: { latitude: globe.lat, longitude: globe.lon, altitude: 0 },
                distance: epic.distance, tilt: 0, heading: 0 });
            labels[0].textContent = "NASA EPIC";
            source.href = "https://epic.gsfc.nasa.gov/archive/natural/" + date.replaceAll("-", "/")
                + "/jpg/epic_1b_" + id + ".jpg";
            source.textContent = date + " · " + globe.utc + " UTC · Original ↗";
            caption = "Drag to compare · Clouds are simulated";
            url = "resources/earth/epic/" + id + ".webp";
        } else if (city) {
            labels[0].textContent = "NASA ISS";
            url = "https://eol.jsc.nasa.gov/DatabaseImages/ESC/large/" + id.slice(0, 6) + "/" + id + ".JPG";
            source.href = url;
            source.textContent = id + " ↗";
            if (city.matrix) {
                setObservationTime(Date.parse(city.utc));
                map.lookAt({ target: { latitude: city.lat, longitude: city.lon, altitude: 0 },
                    distance: cityDistance(city.km), tilt: 0, heading: 0 });
                caption = city.utc.slice(0, 10) + " · Median landmark error " + city.error + " m";
            } else caption = "Photo only · Insufficient landmark agreement";
        } else {
            labels[0].textContent = "AirPano · Denis Efremov";
            url = balloon.image;
            source.href = balloon.page;
            source.textContent = "AirPano · Moscow from the stratosphere ↗";
            caption = "Estimated camera and nighttime lighting";
            setObservationTime(Date.UTC(2015, 3, 9, 21));
            map.lookAt({ target: { latitude: 55.707349, longitude: 37.632939, altitude: 160 },
                distance: 25059.77, tilt: 50.01138, heading: -44.10131 });
        }
        image.alt = labels[0].textContent + " · " + select.selectedOptions[0].text;
        image.src = url;
    }
    image.onload = () => {
        if ((city?.matrix && (image.naturalWidth !== 4256 || image.naturalHeight !== 2832)) ||
            (select.value === balloon.id && (image.naturalWidth !== 800 || image.naturalHeight !== 554))) {
            status.textContent = "Source dimensions changed. Open the original above.";
            return;
        }
        image.hidden = false;
        projectCity();
        range.disabled = range.hidden;
        split();
        status.textContent = caption;
    };
    image.onerror = () => { status.textContent = "Photo unavailable. Choose another view."; };
    range.oninput = split;
    select.onchange = choose;
    dialog.onkeydown = e => e.stopPropagation();
    close.onclick = dialog.oncancel = () => {
        dialog.close();
        dialog.remove();
        map.removeEventListener(MapViewEventNames.Resize, frame);
        map.removeEventListener(MapViewEventNames.AfterRender, projectCity);
        if (map.disposed) return;
        lens.set(previous);
        map.lookAt(pose);
        setObservationTime();
        environment.setClouds(clouds);
        environment.setLights(lights);
        if (mode !== "a") setMode(mode);
    };
    root.append(dialog);
    dialog.showModal();
    if (mode !== "a") setMode("a");
    map.addEventListener(MapViewEventNames.Resize, frame);
    map.addEventListener(MapViewEventNames.AfterRender, projectCity);
    choose();
    select.focus();
}
