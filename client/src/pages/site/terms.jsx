import { contactEmail, emailLink } from './details';

export const terms = {
    title: 'Terms and Conditions',
    description: 'The agreement for using Vibely, including your account, the content you share and the choices you make in a conversation.',
    sections: [
        ['agreement', 'Using Vibely', <>
            <p>These terms are an agreement between you and Vibely. They cover the website, messaging, calls, group tools and updates. When you create an account, you agree to these terms. We record the version you accepted and when you accepted it.</p>
            <p>You must be able to enter this agreement where you live. If local law requires a parent or guardian’s permission, get it before creating an account. Only use Vibely where you are allowed to do so.</p>
        </>],
        ['account', 'Your account', <>
            <p>Use an email address you control and provide accurate account information. Choose a username that does not impersonate someone else. Keep your password, verification codes and recovery keys private.</p>
            <p>Review Active devices in Profile &amp; settings if you suspect someone else has access. Sign out of unfamiliar sessions, secure your email and change your password. Signing out ends access on that device but does not delete your account.</p>
        </>],
        ['conduct', 'Respect for others', <>
            <p>Respect a person’s decision to decline a request, leave a group or stop sharing their location. Do not use Vibely to do any of the following.</p>
            <ul>
                <li>Harass, threaten, exploit or impersonate people, or distribute abusive or illegal material.</li>
                <li>Share someone’s private information, intimate content or location without permission.</li>
                <li>Send spam, run scams, distribute malicious software or collect account details through deception.</li>
                <li>Bypass access controls, scrape personal information or interfere with other people’s use of the service.</li>
            </ul>
        </>],
        ['content', 'Your content and copyright', <>
            <p>You retain your rights in the material you share. You give Vibely a non-exclusive, worldwide permission to store, reproduce, format and transmit that material as needed to run the service. For example, sending a video may involve compressing it and making it available to your chat.</p>
            <p>Share only material you have the right to use. Respect the rights of creators, including those who contribute photos, recordings or files to your groups. Vibely and its licensors retain their rights in the site, software and branding. Third-party licences continue to apply.</p>
        </>],
        ['privacy', 'Privacy and sharing', <>
            <p>Check the audience before you post, especially in a group. People can keep copies, take photos of screens or share what they receive. A timer, view-once setting or later deletion cannot recall copies someone has already made.</p>
            <p>Ordinary chats are readable by the service. Choose the separate Encrypted message option for content protected with recipient keys. Review the Privacy Policy for details on how Vibely handles information.</p>
        </>],
        ['services', 'Calls and external services', <>
            <p>Calls, notifications and live location depend on your connection, device permissions and service availability. Delivery and location accuracy can vary. For emergency assistance, contact local emergency services directly.</p>
            <p>Vibely may link to services such as map providers or offer optional Google sign-in. Their own terms and privacy practices apply when you use their services.</p>
        </>],
        ['access', 'Restrictions and closing an account', <>
            <p>We may restrict access to address harmful conduct, violations of these terms, security incidents or legal requirements. You can request a review by contacting us with your username and an explanation.</p>
            <p>You can stop using Vibely at any time. To request account deletion, email us from the address linked to your account. We may need to verify your identity. Content held independently by other people may remain available to them.</p>
        </>],
        ['changes', 'Changes and local rights', <>
            <p>Features can change or become unavailable. Updates to this agreement will appear here with a revised date and version. Where required, we will provide additional notice or request agreement to a change.</p>
            <p>These terms do not limit rights or remedies that cannot be waived under the law that applies to you. If you have a concern, describe it in an email to <a href={emailLink('Terms and Conditions')}>{contactEmail}</a>. Please leave out passwords and verification codes.</p>
        </>],
    ],
};
