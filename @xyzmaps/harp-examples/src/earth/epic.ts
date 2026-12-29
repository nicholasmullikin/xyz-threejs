import { sensorHeight, type EarthControlsContext } from "@xyzmaps/harp-earth";
import { MapViewEventNames } from "@xyzmaps/harp-mapview/events";
import epic from "./epic.json";

export function compareEpic(root: HTMLElement,
    { map, lens, setObservationTime, getMode, setMode }: Pick<EarthControlsContext,
        "map" | "lens" | "setObservationTime" | "getMode" | "setMode">) {
    const pose = { target: map.target.clone(), distance: map.targetDistance, tilt: map.tilt, heading: map.heading };
    const previous = lens.current, mode = getMode();
    const dialog = document.createElement("dialog");
    dialog.className = "earth-epic";
    dialog.setAttribute("aria-label", "NASA EPIC photo comparison");
    dialog.innerHTML = `
        <div class="epic-photo"><img alt=""></div>
        <div class="epic-divider" aria-hidden="true">↔</div>
        <input type="range" value="50" aria-label="NASA photo share">
        <header><span>NASA EPIC</span><span>Live simulation</span></header>
        <footer>
            <div><select aria-label="NASA photograph"></select><button type="button">Done</button></div>
            <a target="_blank" rel="noopener noreferrer">Original NASA photo ↗</a>
            <small role="status"></small>
        </footer>`;
    const select = dialog.querySelector("select")!;
    const range = dialog.querySelector("input")!;
    const image = dialog.querySelector("img")!;
    const status = dialog.querySelector("small")!;
    const source = dialog.querySelector("a")!;
    const close = dialog.querySelector("button")!;
    const labels = dialog.querySelectorAll<HTMLElement>("header span");
    for (const view of epic.views) {
        const label = ["Indian", "Pacific"].includes(view.name) ? view.name + " Ocean" : view.name;
        select.add(new Option(label, view.id));
    }
    function split() {
        labels[0].style.visibility = range.valueAsNumber === 0 || range.disabled ? "hidden" : "";
        labels[1].style.visibility = range.valueAsNumber === 100 && !range.disabled ? "hidden" : "";
        dialog.style.setProperty("--split", range.value + "%");
        range.setAttribute("aria-valuetext", range.value + "% NASA photo on the left");
    }
    function frame() {
        // Scale the projected square, including its black border, to the same pixel focal length.
        const { clientWidth: width, clientHeight: height } = map.canvas;
        if (!width || !height) return;
        const size = Math.min(width, width >= 1.5 * height ? height * 0.9 : Math.max(height * 0.58, height - 212));
        const gate = 2 * Math.tan(epic.fov * Math.PI / 360);
        const sensor = sensorHeight("full", width / height);
        const focalMm = Math.max(8, sensor * size / (height * gate));
        lens.set({ format: "full", focalMm });
        image.style.width = height * focalMm / sensor * gate + "px";
    }
    function choose() {
        const view = epic.views[select.selectedIndex];
        const date = view.id.slice(0, 8).replace(/(....)(..)(..)/, "$1-$2-$3");
        const timestamp = date + "T" + view.utc + "Z";
        setObservationTime(Date.parse(timestamp));
        map.lookAt({ target: { latitude: view.lat, longitude: view.lon, altitude: 0 },
            distance: epic.distance, tilt: 0, heading: 0 });
        source.href = "https://epic.gsfc.nasa.gov/archive/natural/" + date.replaceAll("-", "/")
            + "/jpg/epic_1b_" + view.id + ".jpg";
        source.textContent = date + " · " + view.utc + " UTC · Original ↗";
        status.textContent = "Loading photograph…";
        image.hidden = range.disabled = true;
        split();
        image.alt = "NASA EPIC over " + select.selectedOptions[0].text;
        image.src = "resources/earth/epic/" + view.id + ".webp";
    }
    image.onload = () => {
        image.hidden = range.disabled = false;
        split();
        status.textContent = "Drag to compare · Clouds are simulated";
    };
    image.onerror = () => { status.textContent = "Photo unavailable. Choose another view."; };
    range.oninput = split;
    select.onchange = choose;
    dialog.onkeydown = e => e.stopPropagation();
    close.onclick = dialog.oncancel = () => {
        dialog.close();
        dialog.remove();
        map.removeEventListener(MapViewEventNames.Resize, frame);
        if (map.disposed) return;
        lens.set(previous);
        map.lookAt(pose);
        setObservationTime();
        if (mode !== "a") setMode(mode);
    };
    root.append(dialog);
    dialog.showModal();
    if (mode !== "a") setMode("a");
    map.addEventListener(MapViewEventNames.Resize, frame);
    frame();
    choose();
    select.focus();
}
