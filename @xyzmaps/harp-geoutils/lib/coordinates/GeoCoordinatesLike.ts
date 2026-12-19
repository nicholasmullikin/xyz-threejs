/*
 * Copyright (C) 2023-     XYZ maps contributors
 * Copyright (C) 2019-2021 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Represents an object with `GeoCoordinates` like interface.
 */
export interface GeoCoordinatesLike {
    /** The latitude in degrees. */
    latitude: number;

    /** The longitude in degrees. */
    longitude: number;

    /** The optional altitude in meters. */
    altitude?: number;
}

/**
 * Type guard to assert that `object` conforms to {@link GeoCoordinatesLike} data interface.
 */
export function isGeoCoordinatesLike(object: unknown): object is GeoCoordinatesLike {
    return (
        typeof object === "object" &&
        object !== null &&
        "latitude" in object && typeof object.latitude === "number" &&
        "longitude" in object && typeof object.longitude === "number" &&
        (!("altitude" in object) || object.altitude === undefined || typeof object.altitude === "number")
    );
}
