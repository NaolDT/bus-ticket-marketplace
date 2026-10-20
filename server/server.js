// require('dotenv').config();

// const express=require('express');
// const cors=require('cors');
// const helmet=require('helmet');
// const morgan=require('morgan');
// const connectDB=require('./config/db');
// const {resolveTenant}=require('./middleware/tenantContext');
// const {listTenantUsers}=require('./controllers/userController');

// const app=express();

// connectDB();

// app.use(helmet());
// app.use(cors());
// app.use(morgan('dev'));
// app.use(express.json());
// app.use(express.urlencoded({extended:false}));
// app.get('/health',(req,res)=>{
//     res.json({status:'ok',timestamp:new Date().toISOString()});
// });
// app.use('/api/tenants',require('./routes/tenantRoutes'));
// app.use('api/t/:tenantSlug/users',resolveTenant,listTenantUsers);

// app.use((err,res,req,next)=>{
// console.error(err.stack);
// res.status(err.status||500).json({error:err.message ||'Internal server error'});
// });
// const PORT=process.env.PORT||5000;
// app.listen(PORT,()=>{
//     console.log(`server is running on port ${PORT} in ${process.env.NODE_ENV} mode`);

// });
const app=require('./app');
const connectDB=require('./config/db');

connectDB();
const PORT=process.env.PORT ||5000;
app.listen(PORT,()=>{
    console.log(`server is running on port ${PORT} in ${process.env.NODE_ENV} mode`);
})