/*
 * Copyright (C) 2023-     XYZ maps contributors
 * Copyright (C) 2019-2021 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Chains two functions for further assigning as one wrapped callback function
 */
export function chainCallbacks<T extends (this: never, ...args: never[]) => unknown>(
    f1: T | null | undefined,
    f2: T
): T {
    return function (this: ThisParameterType<T>, ...args: Parameters<T>): ReturnType<T> {
        if (f1) {
            (f1 as unknown as (this: ThisParameterType<T>, ...args: Parameters<T>) => unknown).apply(this, args);
        }
        return (f2 as unknown as (this: ThisParameterType<T>, ...args: Parameters<T>) => ReturnType<T>).apply(this, args);
    } as unknown as T;
}
