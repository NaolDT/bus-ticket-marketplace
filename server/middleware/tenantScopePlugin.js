// const {getCurrentTenantId}=require('./tenantContext');

// function tenantScopePlugin(schema){
// schema.pre(/^find/,function(){
//     if(this.getOptions().skipTenantScope) return;
//     const tenantId=getCurrentTenantId();
//     if(tenantId){
//         this.where({tenantId});
//     }
// });

// schema.pre('countDocuments',function(){
//     if(this.getOptions().skipTenantScope) return;
//     const tenantId=getCurrentTenantId();
//     if(tenantId){
//         this.where({tenantId});
//     }
// });

// }
// module.exports=tenantScopePlugin;