import mongoose from "mongoose";
import bcrypt from "bcrypt";    


const userSchema = new mongoose.Schema({
    fullName: {
        type: String,
        required: true,
    },
    email: {
        type: String,
        required: true,
        unique: true,
    },
    password: {
        type: String,
        // required: true,
        select: false,
        
    },
    googleId:{
        type:String,
    },
    role: {
        type: String,
        enum: ['user', 'admin'],
        default: 'user',
    },
    accessToken: {
        type: String,
        default: null,
        select: false
    }
},
    {
        timestamps: true
    }
);


userSchema.pre('save', async function (next) {
    console.log("Pre-save hook triggered for user:", this);
    if (!this.isModified('password')) {
        console.log("Password not modified, skipping hashing.");
        return;
    }
    console.log("Hashing password for user:", this.email);
    const salt = await bcrypt.genSalt(10);
    this.password =  await bcrypt.hash(this.password, salt);
});


const comparePassword = async function (candidatePassword) {
    return bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.comparePassword = comparePassword;
const User = mongoose.model('User', userSchema);



export default User;