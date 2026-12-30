// Legal information rendered by legal.html.

const ISSUES_URL = "https://github.com/pierre-schuessler/TimeManager/issues";

const CONTACT_LINK = `<a href="${ISSUES_URL}" target="_blank" rel="noopener">les Issues GitHub du projet</a>`;

/** Rendered HTML for the legal section. */
export function renderLegalSection() {
  return `<section class="legal-section">
    <p class="legal-updated">Dernière mise à jour : 30 décembre 2026</p>

    <h5>Mentions légales</h5>
    <p>Time Manager est édité par Pierre Schüssler, particulier, qui en est également le directeur de la publication. Vous pouvez contacter l'éditeur via ${CONTACT_LINK}. Le site est hébergé par Netlify, Inc., situé au 512 2nd Street, Suite 200, San Francisco, CA 94107, aux États-Unis.</p>

    <h5>Politique de confidentialité (RGPD)</h5>
    <p>Pierre Schüssler est le responsable du traitement des données personnelles collectées par Time Manager. Pour toute question relative à vos données, vous pouvez écrire via ${CONTACT_LINK}.</p>
    <table class="legal-table">
      <thead>
        <tr><th>Catégorie</th><th>Données</th><th>Finalité</th><th>Base légale</th></tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Compte (optionnel)</strong></td>
          <td>Adresse e-mail, mot de passe (haché par Firebase Authentication), identifiant technique (UID)</td>
          <td>Création et authentification du compte, synchronisation entre appareils</td>
          <td>Exécution du contrat (art. 6.1.b)</td>
        </tr>
        <tr>
          <td><strong>Données saisies par vous</strong></td>
          <td>Tâches, sous-tâches, objectifs, échelles de temps, plages d'agenda, statistiques, nom d'affichage, préférences</td>
          <td>Fourniture des fonctionnalités (suivi de temps, agenda, statistiques)</td>
          <td>Exécution du contrat (art. 6.1.b)</td>
        </tr>
        <tr>
          <td><strong>Amis (optionnel)</strong></td>
          <td>Nom d'affichage et, pour vos amis connectés uniquement, tâches, échelles de temps et statistiques, en lecture seule pendant que la fenêtre Amis est ouverte</td>
          <td>Partage de statut avec les personnes ajoutées via un lien d'invitation</td>
          <td>Exécution du contrat (art. 6.1.b) — vous contrôlez les connexions</td>
        </tr>
        <tr>
          <td><strong>Stockage local et cookies techniques</strong></td>
          <td><code>localStorage</code>, cache du service worker (PWA), session Firebase</td>
          <td>Mode hors ligne, thème, session connectée</td>
          <td>Contrat / intérêt légitime (art. 6.1.b et f) — traceurs strictement nécessaires, exemptés de consentement (CNIL)</td>
        </tr>
      </tbody>
    </table>
    <p>Time Manager confie le traitement de vos données à Google Firebase et Google Cloud, qui assurent l'authentification et la base de données en temps réel dans la région europe-west1 en Belgique, ainsi qu'à Netlify, qui assure l'hébergement du site. Vos données de compte sont hébergées dans l'Union européenne, mais Google et Netlify étant des entreprises américaines, des transferts vers les États-Unis peuvent avoir lieu dans le cadre des clauses contractuelles types ou du Data Privacy Framework, conformément au chapitre V du RGPD. Votre compte et vos données synchronisées sont conservés jusqu'à leur suppression ou jusqu'à ce que vous demandiez leur effacement, tandis que vos données locales sont conservées jusqu'à ce que vous les effaciez vous-même.</p>
    <p>Vous disposez d'un droit d'accès, de rectification, d'effacement, de limitation, d'opposition et de portabilité sur vos données, conformément aux articles 15 à 22 du RGPD, et vous pouvez exercer ces droits en écrivant via ${CONTACT_LINK}. Vous pouvez également introduire une réclamation auprès de la CNIL sur son site www.cnil.fr. Le service est réservé aux personnes âgées de plus de 15 ans, sauf accord parental.</p>

    <h5>Cookies et traceurs</h5>
    <p>Time Manager n'utilise aucun traceur de mesure d'audience, de publicité ou de réseaux sociaux. Seuls des stockages strictement nécessaires au fonctionnement du service sont employés, conformément aux recommandations de la CNIL :</p>
    <table class="legal-table">
      <thead>
        <tr><th>Stockage</th><th>Émetteur</th><th>Finalité</th><th>Durée</th></tr>
      </thead>
      <tbody>
        <tr><td>Session Firebase</td><td>Google Firebase</td><td>Session connectée (si compte créé)</td><td>Session / persistance Firebase</td></tr>
        <tr><td><code>localStorage</code></td><td>Time Manager (votre navigateur)</td><td>Données, thème, mode hors ligne</td><td>Jusqu'à effacement par vous</td></tr>
        <tr><td>Cache du service worker</td><td>Time Manager (votre navigateur)</td><td>Chargement hors ligne (PWA)</td><td>Rotation à chaque mise à jour</td></tr>
      </tbody>
    </table>
    <p>Vous pouvez supprimer ces stockages à tout moment depuis les réglages de votre navigateur.</p>

    <h5>Accessibilité (RGAA)</h5>
    <p>Time Manager vise la conformité au RGAA. Aucun audit n'a encore été réalisé, de sorte que le site n'est pas encore conforme. Pour signaler un défaut d'accessibilité ou demander un contenu dans un autre format, vous pouvez écrire via ${CONTACT_LINK}.</p>
  </section>`;
}
