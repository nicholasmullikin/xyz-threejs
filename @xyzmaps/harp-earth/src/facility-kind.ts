// OpenMapTiles classifications shared by the live worker and the ISS study.
type Tags = Record<string,string|boolean|number>
// Untagged strips need some evidence of airport infrastructure before adding lamps.
export function airfieldLight(tags: Tags, features: number) {
    if (tags.lit === false || tags.lit === "no" || tags.surface === "unpaved" ||
        tags.brunnel === "tunnel" || Number(tags.layer) < 0 || Number(tags.level) < 0) return false;
    return tags.lit === true || tags.lit === "yes" || tags.class === "gate" || features > 1;
}
const poi: Record<string,string> = {
    car:"dealer", mall:"mall", department_store:"store", supermarket:"store", parking:"lot",
    casino:"casino", cinema:"cinema", theatre:"cinema", nightclub:"cinema", theme_park:"fairground",
    hotel:"hotel", palace:"landmark", castle:"landmark", monument:"landmark", museum:"landmark",
    stadium:"stadium", university:"university", college:"university", toll_booth:"toll",
    place_of_worship:"worship", events_venue:"venue", exhibition_centre:"venue"
}
export function detailKind(layer:string, tags:Tags, type:number) {
    if(tags.lit==="no" || tags.lit===false || tags.brunnel==="tunnel" || Number(tags.level)<0)return
    const c=String(tags.class), sub=String(tags.subclass)
    if(layer==="transportation_name" && type===2 && ["trunk","primary","secondary"].includes(c)){
        const name=String(tags.ref||tags.name||"")
        if(!name || tags.ramp || tags.surface==="unpaved")return
        let hash=2166136261
        for(const ch of name)hash=Math.imul(hash^ch.charCodeAt(0),16777619)
        return (hash>>>0)%4===0?"whiteRoute":"amberRoute"
    }
    if(layer==="landcover" && type===3 && (c==="park" || tags.subclass==="park"))return "parkland"
    if(layer==="landuse" && type===3){
        if(c==="university" || c==="college")return "university"
        if(c==="religious")return "sanctuary"
        if(c==="theme_park")return "fairground"
    }
    if(layer==="aeroway" && c==="gate" && type===1)return "airGate"
    if(layer!=="poi" || type!==1)return
    if(c==="place_of_worship")return "worship"
    if(c==="hotel" || sub==="hotel"){
        if(/\bcasino\b/i.test(String(tags.name_en||tags.name)))return "casino"
        return "hotel"
    }
    if(Object.hasOwn(poi,sub))return poi[sub]
    if(c!=="car" && Object.hasOwn(poi,c))return poi[c]
}
