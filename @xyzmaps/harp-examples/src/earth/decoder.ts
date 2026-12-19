import { PNGTileDecoderService } from "@xyzmaps/harp-earth/decoder";
import { blendParentHeights } from "./terrain-blend.ts";

PNGTileDecoderService.start(blendParentHeights);
