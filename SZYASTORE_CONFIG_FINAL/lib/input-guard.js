'use strict';
function hasUnsafeKeys(value) {
  const stack=[value]; let count=0;
  while(stack.length){const item=stack.pop();if(!item||typeof item!=='object')continue;
    if(++count>50000)return true;
    for(const key of Object.keys(item)){
      if(key==='__proto__'||key==='constructor'||key==='prototype'||key[0]==='$'||key.includes('.'))return true;
      stack.push(item[key]);
    }
  }return false;
}
module.exports={hasUnsafeKeys};
