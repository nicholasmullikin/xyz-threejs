// Each study has one primary topic. Evidence describes the comparison, independent of media.
const catalog = {
    "External references": [
        ["scene", "Google Maps · camera motion", "Rainier, Manhattan, Campus Point, Central Park", "Map benchmark"],
        ["epic", "NASA EPIC · daylight", "Six views of Earth", "Photographs"],
        ["china", "ISS · Pearl River Delta", "Southern China", "Orbital footage", "/iss/"],
        ["luzon", "ISS · Luzon and Manila", "Philippines", "Orbital footage", "/iss/luzon/"]
    ],
    "Terrain & imagery": [
        ["arctic", "Arctic ocean texture repair", "North Pole · Blue Marble"],
        ["relief", "Elevation grid smoothing", "Garibaldi Lake"],
        ["rainier", "Glacier texture filtering", "Mount Rainier"],
        ["turn", "Missing terrain during a turn", "Central Australia · 4K"],
        ["australia", "Satellite tile boundaries", "Central Australia · 4K"],
        ["levels", "Color across zoom levels", "Colorado · experimental"],
        ["shore", "ESA WorldCover vs NAIP", "Campus Point", "Data sources"]
    ],
    "Vegetation": [
        ["canopy", "Light and texture across tree crowns", "Amazon, Central Park, Olympic, Campus Point"]
    ],
    "Buildings & materials": [
        ["materials", "Daylight on façades", "Manhattan, Chicago, Paris, Tokyo"],
        ["facades", "Window spacing at distance", "Manhattan"],
        ["parapets", "Roof edges and windows", "Manhattan, Chicago, Paris, Tokyo"],
        ["roofs", "Rooftop imagery", "Manhattan"],
        ["skyline", "Sky exposure on walls", "Manhattan"],
        ["occlusion", "Shadows from nearby buildings", "Manhattan"],
        ["shadows", "Sunset flash in shadow maps · frame differences", "Manhattan"],
        ["blocks", "Building tile boundaries", "Manhattan, Chicago, Tokyo"],
        ["walls", "Midpoint of a building fade", "Manhattan, Chicago"]
    ],
    "Light & atmosphere": [
        ["air-cost", "Atmosphere cost during rotation", "United States, Pacific, orbit", "Performance test"],
        ["lighting", "Orbital light calibration", "Orbit to surface"],
        ["haze", "Haze at the 32 km boundary", "Ascent and descent"],
        ["glow", "Last light on ridges", "Rainier, Everest"],
        ["landscapes", "Daylight on snow and rock", "Seasonal mountain views"],
        ["daylight", "Haze and coastal color", "Manhattan, Campus Point, Waikiki"],
        ["stars", "Star detail in motion", "North America"]
    ],
    "Clouds & weather": [
        ["polar", "Polar cloud filtering", "North Pole · NOAA forecast"],
        ["dateline", "Cloud seam at 180° longitude", "North and South Pacific, Bering Sea, Southern Ocean"],
        ["forecast", "Forecast coverage and depth", "NOAA GFS · global"],
        ["weather-flight", "Flight through a forecast", "Pacific, Atlantic, Central US"],
        ["rims", "Self-shadowing on cloud edges", "Cumulus"],
        ["billows", "Repeating cloud shapes", "Broken cloud decks"],
        ["clouds", "Orbital to volumetric clouds", "South Pacific"],
        ["cloud-load", "Cloud continuity on slow links", "United States", "Performance test"]
    ],
    "Water": [
        ["water", "Water color during tile fades", "Coasts, rivers and lagoons"],
        ["shoals", "Shallow banks and deep water", "Florida Keys, Pontchartrain, Campus Point"],
        ["glitter", "Glare across flight strips", "Campus Point"]
    ],
    "Night lighting": [
        ["skyglow", "City light on clouds", "New York, Tokyo"],
        ["night", "Harbor lights to orbit", "Los Angeles"],
        ["streets", "City glow to individual streets", "Berlin, Paris"],
        ["fixtures", "Placement of 850 street lamps", "Paris, Berlin"],
        ["near-streets", "Road detail at low angles", "Berlin, Paris, Manhattan"],
        ["walls-lit", "Street light on façades", "Berlin, Paris, Manhattan"],
        ["window-light", "Distant window lighting", "Manhattan, Chicago, Berlin"]
    ],
    "Streaming & memory": [
        ["return-detail", "Detail on a repeat descent", "Manhattan, Rainier, Chicago, Tokyo", "Performance test"],
        ["helsinki", "LiDAR survey refinement", "Helsinki", "Performance test"],
        ["approach", "Ground detail on approach", "Rainier, Campus Point, Manhattan", "Performance test"],
        ["grazing", "Detail at grazing angles", "Manhattan", "Performance test"],
        ["hold", "First frame of a drag", "Fixed cameras", "Performance test"],
        ["mobile", "Imagery under a 32 MiB budget", "Manhattan", "Performance test"],
        ["reuse", "Retaining detail on zoom out", "Manhattan", "Performance test"],
        ["routes", "Image reuse on repeat flights", "Mount Rainier", "Performance test"],
        ["dives", "Cached imagery on descent", "Rainier, Manhattan", "Performance test"],
        ["stride", "Predicting the next download", "Manhattan, Rainier, Chicago, Tokyo", "Performance test"]
    ],
    "Geometry & frame time": [
        ["backdrop", "Background startup and idle rendering", "Blog · US fly-in", "Performance test"],
        ["cadence", "Frame stalls during zoom", "Manhattan", "Performance test"],
        ["partition", "Visible building batches", "Midtown Manhattan", "Performance test"],
        ["center-block", "Time to first skyline", "Manhattan, Chicago, Tokyo", "Performance test"],
        ["arrival", "Building readiness on arrival", "Midtown Manhattan", "Performance test"],
        ["reversal", "Reversing a building approach", "Midtown Manhattan", "Performance test"],
        ["texture", "Time to rooftop detail", "Manhattan, Chicago, Tokyo", "Performance test"]
    ]
}

// A study answers one primary question, even when its subjects overlap.
const questions = {
    "Appearance": ["How do light, color and surface detail change?",
        "relief rainier levels shore canopy materials facades parapets roofs skyline occlusion glow landscapes daylight forecast rims billows shoals skyglow streets fixtures near-streets walls-lit window-light"],
    "Continuity": ["Do seams, flashes or abrupt transitions appear?",
        "turn australia arctic polar shadows blocks walls lighting haze stars dateline weather-flight clouds cloud-load water glitter night hold"],
    "Detail on arrival": ["How much detail is ready when the camera arrives?",
        "return-detail helsinki approach grazing routes dives stride center-block arrival reversal texture"],
    "Rendering cost": ["What does the scene cost in time, work or memory?",
        "air-cost mobile reuse backdrop cadence partition"],
    "Reference agreement": ["How closely does the render match another source?",
        "scene epic china luzon"]
}

module.exports = {catalog, questions}
