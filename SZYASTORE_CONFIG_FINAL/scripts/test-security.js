const assert=require('assert');const {hasUnsafeKeys}=require('../lib/input-guard');
for(const v of [JSON.parse('{"__proto__":{}}'),{email:{$ne:null}},{a:[{constructor:{}}]},{'a.b':1}])assert.strictEqual(hasUnsafeKeys(v),true);
for(const v of [null,{email:'a@b.com',price:10},{items:[{name:'$test',qty:1}]}])assert.strictEqual(hasUnsafeKeys(v),false);
console.log('Input guard: 7 assertions passed');
