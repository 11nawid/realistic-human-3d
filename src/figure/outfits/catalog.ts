import type { OutfitId } from '../core/types';
export interface OutfitOption{ id:OutfitId;name:string;subtitle:string;previewImage?:string;swatchTop:string;swatchBottom:string;swatchAccent:string;}
export const OUTFIT_CATALOG:readonly OutfitOption[]=[
 {id:'magenta_kurti',name:'Maroon block-print kurti',subtitle:'Notched neckline, three-quarter sleeves, wide-leg blue denim',swatchTop:'#812c30',swatchBottom:'#34516d',swatchAccent:'#ddba9a'},
 {id:'butter',name:'Physics studio skirt',subtitle:'NeDO cloth, pinned waist and moving body contacts',swatchTop:'#c7bdb0',swatchBottom:'#725963',swatchAccent:'#555e70'}
];
