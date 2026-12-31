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
        trim: true,
    },
    password: {
        type: String,
        // required: true,
        select: false,
        
    },
    googleId:{
        type:String,
    },
    facebookId:{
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
        timestamps: true,
        toJSON: { transform(_, data) {
            delete data.password;
            delete data.accessToken;
            delete data.googleId;
            delete data.facebookId;
        } }
    }
);


userSchema.index({ email: 1 }, { name: "email_lookup", collation: { locale: "en", strength: 2 } });

for (const field of ["googleId", "facebookId"]) {
    userSchema.index({ [field]: 1 }, { unique: true, partialFilterExpression: { [field]: { $type: "string" } } });
}

userSchema.pre('save', async function () {
    if (!this.isModified('password')) {
        return;
    }
    const salt = await bcrypt.genSalt(10);
    this.password =  await bcrypt.hash(this.password, salt);
});


const comparePassword = async function (candidatePassword) {
    return bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.comparePassword = comparePassword;
userSchema.statics.byEmail = function (email) {
    return this.findOne({ email }).collation({ locale: "en", strength: 2 });
};
const User = mongoose.model('User', userSchema);



export default User;
