const {Store}=require('express-session');
class MongoSessionStore extends Store {
  async init(database){
    this.collection=database.collection('sessions');
    await this.collection.createIndex({expiresAt:1},{expireAfterSeconds:0});
    await this.collection.createIndex({userId:1});
  }
  run(fn,cb){Promise.resolve().then(()=>{if(!this.collection)throw new Error('Session database unavailable');return fn(this.collection);}).then(v=>{if(cb)cb(null,v);},e=>{if(cb)cb(e);else this.emit('disconnect');});}
  expiry(value){const date=new Date(value.cookie&&value.cookie.expires||Date.now()+7*86400000);if(!Number.isFinite(date.getTime()))throw new Error('Invalid session expiry');return date;}
  get(id,cb){this.run(async c=>{const d=await c.findOne({_id:id,expiresAt:{$gt:new Date()}});return d?JSON.parse(d.value):null;},cb);}
  // userId/role are stored next to the serialized session so that a user's sessions
  // can be revoked (password reset, account deletion, manager permission changes).
  set(id,value,cb){
    const user=value&&value.user;
    const doc={_id:id,value:JSON.stringify(value),expiresAt:this.expiry(value),userId:user&&Number.isSafeInteger(Number(user.id))?Number(user.id):null,role:user?String(user.role||''):null};
    this.run(c=>c.replaceOne({_id:id},doc,{upsert:true}).then(()=>undefined),cb);
  }
  destroy(id,cb){this.run(c=>c.deleteOne({_id:id}).then(()=>undefined),cb);}
  touch(id,value,cb){this.run(c=>c.updateOne({_id:id},{$set:{expiresAt:this.expiry(value)}}).then(()=>undefined),cb);}
  destroyByUser(userId,role,cb){
    const filter={userId:Number(userId)};if(role)filter.role=String(role);
    this.run(c=>c.deleteMany(filter).then(r=>Number(r&&r.deletedCount)||0),cb);
  }
}
module.exports=MongoSessionStore;
