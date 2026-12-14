import { PNGTileDecoderService } from "@xyzmaps/harp-earth/decoder";
import { blendParentHeights } from "./terrain-blend";

PNGTileDecoderService.start(blendParentHeights);
