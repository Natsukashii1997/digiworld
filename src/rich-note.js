export const NOTE_MAX = 20000;
export const INKS = [
  ["red", "红色"],
  ["blue", "蓝色"],
  ["green", "绿色"],
  ["yellow", "黄色"],
  ["gray", "灰色"],
];
const INK = /\[([^[\]\n]+)\]\{(red|blue|green|yellow|gray)\}/g;

export const plainText = (text) => text.replace(INK, "$1");

