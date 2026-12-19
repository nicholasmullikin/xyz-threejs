/*
 * Copyright (C) 2023-     XYZ maps contributors
 * Copyright (C) 2020-2021 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */
import { assert, expect } from "chai";
import * as sinon from "sinon";
import * as THREE from "three";

import { OutlineEffect } from "../lib/composing/Outline";

//    Mocha discourages using arrow functions, see https://mochajs.org/#arrow-functions

const cameraMock: { fov: number; rotation: { z: number; }; quaternion: THREE.Quaternion; matrixWorld: THREE.Matrix4; } = {
    fov: 40,
    rotation: {
        z: 0
    },
    quaternion: new THREE.Quaternion(),
    matrixWorld: new THREE.Matrix4()
};

const sceneMock = {
    traverse: (callback: (object: THREE.Object3D) => void) => {
        //
    }
};

const rendererMock = {
    autoClear: false,
    domElement: undefined,
    shadowMap: {
        enabled: true
    },

    render: (scene: THREE.Scene, camera: THREE.Camera): void => {
        //
    }
};

describe("Outline", function () {
    function createOutlineEffect(): OutlineEffect {
        const outlineEffect = new OutlineEffect(rendererMock as unknown as THREE.WebGLRenderer);
        return outlineEffect;
    }

    it("create", function () {
        const outlineEffect = createOutlineEffect();
        expect(outlineEffect).to.not.be.equal(undefined);
    });

    it("create accessors", function () {
        const renderer: { autoClear: boolean; domElement: undefined; shadowMap: { enabled: boolean; }; } = {
            autoClear: false,
            domElement: undefined,
            shadowMap: {
                enabled: true
            }
        };

        const outlineEffect = new OutlineEffect(renderer as unknown as THREE.WebGLRenderer);
        expect(outlineEffect).to.not.be.equal(undefined);
        expect(outlineEffect.autoClear).to.be.equal(renderer.autoClear);
        expect(outlineEffect.domElement).to.be.equal(renderer.domElement);
        expect(outlineEffect.shadowMap).to.be.equal(renderer.shadowMap);
    });

    it("render", function () {
        const outlineEffect = createOutlineEffect();
        const traverseStub = sinon.stub(sceneMock, "traverse");
        const renderStub = sinon.stub(rendererMock, "render");
        outlineEffect.render(sceneMock as unknown as THREE.Scene, cameraMock as unknown as THREE.Camera);
        assert(traverseStub.called);
        assert(renderStub.called);
        traverseStub.restore();
        renderStub.restore();
    });
});
