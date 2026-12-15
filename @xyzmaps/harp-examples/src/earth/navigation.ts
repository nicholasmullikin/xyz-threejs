import { MapViewEventNames } from "@xyzmaps/harp-mapview/events";
import type { MapView } from "@xyzmaps/harp-mapview";
import { MapControls, MapControlsUI } from "@xyzmaps/harp-map-controls";
export { createEarthMap } from "@xyzmaps/harp-earth/startup";

export function navigation(map: MapView) {
    const controls = new MapControls(map, false);
    controls.maxTiltAngle = 89;
    controls.continuousWheelZoom = true;
    controls.zoomLevelDeltaOnMouseWheel = 0.32;
    controls.zoomInertiaDampingDuration = 0.15;
    const ui = new MapControlsUI(controls);
    ui.domElement.id = "earth-navigation";
    const navigationLabels = ["Zoom in", "Zoom out", "Reset north", "Toggle tilt"];
    ui.domElement.querySelectorAll("button").forEach((button, index) => {
        button.setAttribute("aria-label", navigationLabels[index]);
        button.title = navigationLabels[index];
    });
    map.canvas.parentElement!.appendChild(ui.domElement);
    map.addEventListener(MapViewEventNames.Dispose, () => {
        controls.dispose();
        ui.domElement.remove();
    });
    return controls;
}

export function detail() {
    return import(/* webpackChunkName: "earth-detail" */ "./detail");
}
