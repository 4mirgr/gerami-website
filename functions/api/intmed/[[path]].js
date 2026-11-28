import {handleIntmedBridge} from '../../../server/intmed-bridge.mjs';
export const onRequest=({request})=>handleIntmedBridge(request);
