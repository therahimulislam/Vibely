import toast from 'react-hot-toast';
import './welcome-toast.css';

export function showWelcome({ verified = false } = {}) {
    toast.custom(({ visible }) => (
        <div className="welcome-toast" role="status" data-visible={visible}>
            <img src="/icons/vibely.svg" width="32" height="32" alt="" />
            <div>
                Welcome to <strong>Vibely</strong>
                {verified && <small>Email verified</small>}
            </div>
        </div>
    ), { id: 'vibely-welcome', duration: 2300 });
}
