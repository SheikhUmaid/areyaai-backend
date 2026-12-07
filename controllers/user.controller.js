import User from "../models/user.model.js";
import jwt from "jsonwebtoken";


const registerUser = async (req, res) => {
    try {
        const { fullName, email, password } = req.body;


        if (!fullName || !email || !password) {
            return res.status(400).json({ message: "All fields are required" });
        }

        // Check if the user already exists
        const existingUser = await User.findOne({ email });
        if (existingUser) {
            return res
                .status(400)
                .json({ message: "User already exists" });
        }

        // Create a new user
        const newUser = User({ fullName, email, password });
        await newUser.save();
        newUser.password = undefined; // Hide the password in the response

        return res.status(201).json({ message: "User registered successfully", user: newUser });
    } catch (error) {
        return res.status(500).json({ message: "Server error", error: error.message });
    }
};



const loginUser = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                message: "email and password is required",
            })
        }

        // Check if the user exists
        const user = await User.findOne({ email }).select("+password");
        if (!user) {
            return res.status(400).json({ message: "Invalid email or password" });
        }

        // Check if the password is correct
        const isMatch = await user.comparePassword(password);
        if (!isMatch) {
            return res.status(400).json({ message: "Invalid email or password" });
        }

        // Generate a JWT token
        const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
            expiresIn: "100d",
        });
        res.cookie('token', token, {
            httpOnly: true,                  // Prevents JavaScript from reading the cookie (XSS protection)
            secure: process.env.NODE_ENV === 'production', // Use true in production with HTTPS
            sameSite: 'none',                 // Cross-site protection
            maxAge: 100 * 24 * 60 * 60 * 1000, // 100 days in milliseconds
        });
        user.accessToken = token;

        await user.save();

        user.password = undefined; // Hide the password in the response
        return res.status(200).json({ accessToken: token, user });
    } catch (error) {
        return res.status(500).json({ message: "Server error", error: error.message });
    }
};



const profile = async (req, res) => {
    try {
        const id = req.user._id;

        const user = await User.findById(id);
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        return res.status(200).json({ user });
    } catch (error) {
        return res.status(500).json({ message: "Server error", error: error.message });
    }
};

const updateProfile = async (req, res) => {
    try {
        const id = req.user._id;
        const { fullName, email, password } = req.body;

        const user = await User.findById(id);
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" })
        }
        if (user._id.toString() !== id.toString()) {
            return res.status(403).json({ success: false, message: "You are not authorized to update this profile" })
        }

        if (fullName) user.fullName = fullName;
        if (email) user.email = email;
        if (password) user.password = password;

        await user.save();
        user.password = undefined; // Hide the password in the response

        return res.status(200).json({ success: true, message: "Profile updated successfully", user })
    } catch (error) {
        return res.status(500).json({ success: false, message: "Server error", error: error.message })
    }
}

const deleteProfile = async (req, res) => {
    try {
        const id = req.user._id;

        const user = await User.findById(id);
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" })
        }
        if (user._id.toString() !== id.toString()) {
            return res.status(403).json({ success: false, message: "You are not authorized to delete this profile" })
        }

        await User.findByIdAndDelete(id);

        return res.status(200).json({ success: true, message: "Profile deleted successfully" })
    } catch (error) {
        return res.status(500).json({ success: false, message: "Server error", error: error.message })
    }
}


const logoutProfile = async (req, res) => {
    try {
        const id = req.user._id;

        const user = await User.findById(id);
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" })
        }
        if (user._id.toString() !== id.toString()) {
            return res.status(403).json({ success: false, message: "You are not authorized to update this profile" })
        }
        res.clearCookie("token", {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
        });
        user.accessToken = null;
        await user.save()

        return res.status(200).json({ "message": "Logged out succesfully" })
    } catch (error) {
        return res.status(500).json({ "message": "internal server error" })
    }

}


const generateResetPasswordLink = async (req, res) => {
    try {
        console.log("Hello")
        const { email } = req.body;
        const user = await User.findOne({ email });

        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        // Create a secret payload containing the user ID (and optionally their current password hash for security)
        const secret = process.env.JWT_SECRET + user.password; 
        
        // Generate a token that expires in 15 minutes
        const resetToken = jwt.sign({ id: user._id }, secret, { expiresIn: '15m' });

        // Construct the reset URL with the token and user id
        const resetUrl = `http://localhost:5173/reset-password?id=${user._id}&token=${resetToken}`;

        // Send email with resetUrl...

        res.status(200).json({ 
            success: true, 
            message: 'Password reset link sent to email',
            debugResetUrl: resetUrl // For testing
        });

    } catch (error) {
        res.status(500).json({ success: false, message: 'Server error: ' + error.message });
    }
};


const resetPassword = async (req, res) => {
    try {
        // Grab id and token from URL query parameters (?id=...&token=...)
        const { id, token } = req.query;
        // Grab the new password securely from the request body
        const { newPassword } = req.body;

        if (!id || !token || !newPassword) {
            return res.status(400).json({ success: false, message: 'All fields are required' });
        }

        const user = await User.findById(id);
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        // Recreate the same secret used to sign the token
        const secret = process.env.JWT_SECRET + user.password;

        try {
            // Verify token (will throw an error if expired or tampered with)
            jwt.verify(token, secret);
        } catch (err) {
            return res.status(400).json({ success: false, message: 'Invalid or expired password reset link' });
        }

        // Hash the new password
        // const salt = await bcrypt.genSalt(10);
        user.password = newPassword

        await user.save();

        res.status(200).json({ success: true, message: 'Password reset successfully!' });

    } catch (error) {
        res.status(500).json({ success: false, message: 'Server error: ' + error.message });
    }
};



export { registerUser, loginUser, profile, updateProfile, deleteProfile, logoutProfile, generateResetPasswordLink, resetPassword };
