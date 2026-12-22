// SPDX-License-Identifier: GPL-3.0-only
// Roll positions belong only to this picker. A project records the stable stock
// index and the physical format so it travels between the browser and desktop.
export function validMotionFormat(library,stock,format){
  return format===library.defaults.format||
    !!library.motionRolls?.some(roll=>roll.stock===stock&&roll.format===format);
}

export function motionLibrary(library){
  const {stocks,defaults,motionRolls}=library;
  const rolls=motionRolls.map(roll=>({...stocks[roll.stock],...roll,category:roll.format}));
  const grade=index=>{
    const roll=motionRolls[index-stocks.length];
    return roll?{stock:roll.stock,format:roll.format}:{stock:index,format:defaults.format};
  };
  function selected({stock,format}){
    const offset=motionRolls.findIndex(roll=>roll.stock===stock&&roll.format===format);
    return offset===-1?stock:stocks.length+offset;
  }
  return {stocks:[...stocks,...rolls],recommended:rolls.map(r=>r.key),grade,selected,initial:grade(stocks.length)};
}
