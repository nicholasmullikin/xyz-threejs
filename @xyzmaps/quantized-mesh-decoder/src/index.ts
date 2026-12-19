const QUANTIZED_MESH_HEADER = new Map([
  ['centerX', Float64Array.BYTES_PER_ELEMENT],
  ['centerY', Float64Array.BYTES_PER_ELEMENT],
  ['centerZ', Float64Array.BYTES_PER_ELEMENT],

  ['minHeight', Float32Array.BYTES_PER_ELEMENT],
  ['maxHeight', Float32Array.BYTES_PER_ELEMENT],

  ['boundingSphereCenterX', Float64Array.BYTES_PER_ELEMENT],
  ['boundingSphereCenterY', Float64Array.BYTES_PER_ELEMENT],
  ['boundingSphereCenterZ', Float64Array.BYTES_PER_ELEMENT],
  ['boundingSphereRadius', Float64Array.BYTES_PER_ELEMENT],

  ['horizonOcclusionPointX', Float64Array.BYTES_PER_ELEMENT],
  ['horizonOcclusionPointY', Float64Array.BYTES_PER_ELEMENT],
  ['horizonOcclusionPointZ', Float64Array.BYTES_PER_ELEMENT]
])

function decodeZigZag (value: number) {
  return (value >> 1) ^ (-(value & 1))
}

function decodeHeader (dataView: DataView) {
  let position = 0
  const header: Record<string, number> = {}

  for (let [key, bytesCount] of QUANTIZED_MESH_HEADER) {
    const getter = bytesCount === 8 ? dataView.getFloat64 : dataView.getFloat32

    header[key] = getter.call(dataView, position, true)
    position += bytesCount
  }

  return { header, headerEndPosition: position }
}

function decodeVertexData (dataView: DataView, headerEndPosition: number) {
  let position = headerEndPosition
  const elementsPerVertex = 3
  const vertexCount = dataView.getUint32(position, true)
  const vertexDataLength = vertexCount * elementsPerVertex
  if (vertexDataLength > 0xffffffff || vertexCount > Math.floor((dataView.byteLength - position - 4) / 6)) {
    throw new RangeError('Invalid quantized-mesh vertex count')
  }
  const vertexData = new Uint16Array(vertexDataLength)

  position += Uint32Array.BYTES_PER_ELEMENT

  const bytesPerArrayElement = Uint16Array.BYTES_PER_ELEMENT
  const elementArrayLength = vertexCount * bytesPerArrayElement
  const uArrayStartPosition = position
  const vArrayStartPosition = uArrayStartPosition + elementArrayLength
  const heightArrayStartPosition = vArrayStartPosition + elementArrayLength

  let u = 0
  let v = 0
  let height = 0

  for (let i = 0; i < vertexCount; i++) {
    u += decodeZigZag(dataView.getUint16(uArrayStartPosition + bytesPerArrayElement * i, true))
    v += decodeZigZag(dataView.getUint16(vArrayStartPosition + bytesPerArrayElement * i, true))
    height += decodeZigZag(dataView.getUint16(heightArrayStartPosition + bytesPerArrayElement * i, true))

    vertexData[i] = u
    vertexData[i + vertexCount] = v
    vertexData[i + vertexCount * 2] = height
  }

  position += elementArrayLength * 3

  return { vertexData, vertexDataEndPosition: position }
}

function decodeIndex (buffer: ArrayBuffer, position: number, indicesCount: number, bytesPerIndex: number, maxIndex: number, encoded = true) {
  const IndexArray = bytesPerIndex === 2 ? Uint16Array : Uint32Array
  const codes = new IndexArray(buffer, position, indicesCount)
  if (!encoded) {
    for (const index of codes) if (index >= maxIndex) throw new RangeError('Mesh index exceeds vertex count')
    return codes
  }

  let highest = 0
  for (let i = 0; i < indicesCount; ++i) {
    const code = codes[i]
    if (code > highest || highest - code >= maxIndex) throw new RangeError('Mesh index exceeds vertex count')
    if (code === 0) ++highest
  }

  const indices = new IndexArray(indicesCount)
  highest = 0
  for (let i = 0; i < indices.length; ++i) {
    const code = codes[i]
    indices[i] = highest - code
    if (code === 0) ++highest
  }

  return indices
}

function decodeTriangleIndices (dataView: DataView, vertexData: Uint16Array, vertexDataEndPosition: number) {
  let position = vertexDataEndPosition
  const elementsPerVertex = 3
  const vertexCount = vertexData.length / elementsPerVertex
  const bytesPerIndex = vertexCount > 65536
    ? Uint32Array.BYTES_PER_ELEMENT
    : Uint16Array.BYTES_PER_ELEMENT

  if (position % bytesPerIndex !== 0) {
    position += bytesPerIndex - (position % bytesPerIndex)
  }

  const triangleCount = dataView.getUint32(position, true)
  position += Uint32Array.BYTES_PER_ELEMENT

  const triangleIndicesCount = triangleCount * 3
  if (triangleIndicesCount > Math.floor((dataView.byteLength - position) / bytesPerIndex)) {
    throw new RangeError('Invalid quantized-mesh triangle count')
  }
  const triangleIndices = decodeIndex(
    dataView.buffer,
    position,
    triangleIndicesCount,
    bytesPerIndex,
    vertexCount
  )
  position += triangleIndicesCount * bytesPerIndex

  return {
    triangleIndicesEndPosition: position,
    triangleIndices
  }
}

function decodeEdgeIndices (dataView: DataView, vertexData: Uint16Array, triangleIndicesEndPosition: number) {
  let position = triangleIndicesEndPosition
  const elementsPerVertex = 3
  const vertexCount = vertexData.length / elementsPerVertex
  const bytesPerIndex = vertexCount > 65536
    ? Uint32Array.BYTES_PER_ELEMENT
    : Uint16Array.BYTES_PER_ELEMENT

  function readEdge () {
    const count = dataView.getUint32(position, true)
    position += Uint32Array.BYTES_PER_ELEMENT
    if (count > vertexCount || count * bytesPerIndex > dataView.byteLength - position) {
      throw new RangeError('Invalid edge vertex count')
    }
    const edge = decodeIndex(dataView.buffer, position, count, bytesPerIndex, vertexCount, false)
    position += count * bytesPerIndex
    return edge
  }

  return {
    westIndices: readEdge(),
    southIndices: readEdge(),
    eastIndices: readEdge(),
    northIndices: readEdge(),
    edgeIndicesEndPosition: position
  }
}

function decodeVertexNormalsExtension (extensionDataView: DataView) {
  return new Uint8Array(
    extensionDataView.buffer, extensionDataView.byteOffset, extensionDataView.byteLength
  )
}

function decodeWaterMaskExtension (extensionDataView: DataView) {
  return extensionDataView.buffer.slice(
    extensionDataView.byteOffset,
    extensionDataView.byteOffset + extensionDataView.byteLength
  )
}

function decodeMetadataExtension (extensionDataView: DataView) {
  const jsonLength = extensionDataView.getUint32(0, true)
  if (jsonLength > extensionDataView.byteLength - Uint32Array.BYTES_PER_ELEMENT) {
    throw new RangeError('Metadata JSON length exceeds extension data')
  }
  const jsonBytes = new Uint8Array(
    extensionDataView.buffer,
    extensionDataView.byteOffset + Uint32Array.BYTES_PER_ELEMENT,
    jsonLength
  )
  const jsonString = new TextDecoder('utf-8').decode(jsonBytes)
  return JSON.parse(jsonString)
}

function decodeExtensions (dataView: DataView, indicesEndPosition: number) {
  const extensions: DecodedMesh["extensions"] = {}

  if (dataView.byteLength <= indicesEndPosition) {
    return { extensions, extensionsEndPosition: indicesEndPosition }
  }

  let position = indicesEndPosition

  while (position < dataView.byteLength) {
    const extensionId = dataView.getUint8(position)
    position += Uint8Array.BYTES_PER_ELEMENT

    const extensionLength = dataView.getUint32(position, true)
    position += Uint32Array.BYTES_PER_ELEMENT

    const extensionView = new DataView(dataView.buffer, position, extensionLength)

    switch (extensionId) {
      case 1: {
        extensions.vertexNormals = decodeVertexNormalsExtension(extensionView)

        break
      }
      case 2: {
        extensions.waterMask = decodeWaterMaskExtension(extensionView)

        break
      }
      case 4: {
        extensions.metadata = decodeMetadataExtension(extensionView)

        break
      }
      default: {
        console.warn(`Unknown extension with id ${extensionId}`)
      }
    }

    position += extensionLength
  }

  return { extensions, extensionsEndPosition: position }
}

export const DECODING_STEPS = {
  header: 0,
  vertices: 1,
  triangleIndices: 2,
  edgeIndices: 3,
  extensions: 4
}

const DEFAULT_OPTIONS = {
  maxDecodingStep: DECODING_STEPS.extensions
}

interface DecodedMesh {
  header: Record<string, number>
  vertexData: Uint16Array
  triangleIndices: Uint16Array | Uint32Array
  westIndices: Uint16Array | Uint32Array
  northIndices: Uint16Array | Uint32Array
  eastIndices: Uint16Array | Uint32Array
  southIndices: Uint16Array | Uint32Array
  extensions: { vertexNormals?: Uint8Array; waterMask?: ArrayBufferLike; metadata?: unknown }
}

export default function decode (data: ArrayBuffer): DecodedMesh
export default function decode (data: ArrayBuffer, userOptions: {maxDecodingStep?: number}): Partial<DecodedMesh>
export default function decode (data: ArrayBuffer, userOptions?: {maxDecodingStep?: number}) {
  const options = Object.assign({}, DEFAULT_OPTIONS, userOptions)
  const view = new DataView(data)
  const { header, headerEndPosition } = decodeHeader(view)

  if (options.maxDecodingStep < DECODING_STEPS.vertices) {
    return { header }
  }

  const { vertexData, vertexDataEndPosition } = decodeVertexData(view, headerEndPosition)

  if (options.maxDecodingStep < DECODING_STEPS.triangleIndices) {
    return { header, vertexData }
  }

  const {
    triangleIndices,
    triangleIndicesEndPosition
  } = decodeTriangleIndices(view, vertexData, vertexDataEndPosition)

  if (options.maxDecodingStep < DECODING_STEPS.edgeIndices) {
    return { header, vertexData, triangleIndices }
  }

  const {
    westIndices,
    southIndices,
    eastIndices,
    northIndices,
    edgeIndicesEndPosition
  } = decodeEdgeIndices(view, vertexData, triangleIndicesEndPosition)

  if (options.maxDecodingStep < DECODING_STEPS.extensions) {
    return {
      header,
      vertexData,
      triangleIndices,
      westIndices,
      northIndices,
      eastIndices,
      southIndices
    }
  }

  const { extensions } = decodeExtensions(view, edgeIndicesEndPosition)

  return {
    header,
    vertexData,
    triangleIndices,
    westIndices,
    northIndices,
    eastIndices,
    southIndices,
    extensions
  }
}
